// Fills YOUR LOCAL Supabase (Docker) with made-up people to develop against:
// you, four friends, one person in a shared group only, and one stranger, with
// revealed picks for the last three weeks, a pick for the upcoming reveal, and
// a few likes and comments.
//
// Usage (after `npx supabase start` and `npm run db:use -- local`):
//   npm run db:seed-local
//
// It refuses to run unless `.env.development.local` points at this computer,
// so it can never touch the shared test project or the live one. Running it
// again keeps everyone already there and adds only what's missing.
// `npx supabase db reset` wipes the local database and runs every migration
// again (then run this again).
//
// Every account's password is "radia-local" (local only).

import { createClient } from "@supabase/supabase-js";
import { testSettings } from "../lib/env-files.mjs";

const env = testSettings();
const URL = env.NEXT_PUBLIC_SUPABASE_URL;
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(URL)) {
  console.error("Stopped: .env.development.local doesn't point at your local Supabase. Run `npm run db:use -- local` first.");
  process.exit(1);
}

const PASSWORD = "radia-local";
const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
const noSession = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
const admin = createClient(URL, env.SUPABASE_SECRET_KEY, { auth: noSession });

const PEOPLE = [
  { key: "you", name: "Ben (local)" },
  { key: "alex", name: "Alex (local)" },
  { key: "jordan", name: "Jordan (local)" },
  { key: "riley", name: "Riley (local)" },
  { key: "casey", name: "Casey (local)" },
  { key: "morgan", name: "Morgan (local)" }, // in the group only, not a friend
  { key: "stranger", name: "Stranger (local)" }, // no connection at all
];
const FRIENDS = ["alex", "jordan", "riley", "casey"];
const GROUP = { name: "Local crew", members: ["alex", "jordan", "morgan"] };

const SONGS = [
  ["4cOdK2wGLETKBW3PvgPWqT", "Never Gonna Give You Up", "Rick Astley", "Whenever You Need Somebody"],
  ["0VjIjW4GlUZAMYd2vXMi3b", "Blinding Lights", "The Weeknd", "After Hours"],
  ["3n3Ppam7vgaVa1iaRUc9Lp", "Mr. Brightside", "The Killers", "Hot Fuss"],
  ["7qiZfU4dY1lWllzX7mPBI3", "Shape of You", "Ed Sheeran", "÷"],
  ["2Fxmhks0bxGSBdJ92vM42m", "bad guy", "Billie Eilish", "WHEN WE ALL FALL ASLEEP, WHERE DO WE GO?"],
  ["5ghIJDpPoe3CfHMGu71E6T", "Smells Like Teen Spirit", "Nirvana", "Nevermind"],
  ["40riOy7x9W7GXjyGp4pjAv", "Hotel California", "Eagles", "Hotel California"],
];

// The latest reveal (Sunday 13:00 Brisbane = Sunday 03:00 UTC) at or before now.
function latestReveal(now = new Date()) {
  const reveal = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 3));
  reveal.setUTCDate(reveal.getUTCDate() - reveal.getUTCDay());
  if (reveal > now) reveal.setUTCDate(reveal.getUTCDate() - 7);
  return reveal;
}

function pick(revealAt, songIndex, caption) {
  const [id, track, artist, album] = SONGS[songIndex % SONGS.length];
  return {
    reveal_at: revealAt.toISOString(),
    spotify_track_id: id,
    track_name: track,
    artist_name: artist,
    album_name: album,
    album_art_url: "https://i.scdn.co/image/ab67616d0000b273local",
    spotify_url: `https://open.spotify.com/track/${id}`,
    caption,
  };
}

async function must(promise, what) {
  const { data, error } = await promise;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

async function person({ key, name }) {
  const email = `radia-local-${key}@example.com`;
  const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  let user = list?.users.find((u) => u.email === email);
  if (!user) {
    user = (
      await must(
        admin.auth.admin.createUser({
          email,
          password: PASSWORD,
          email_confirm: true,
          user_metadata: { display_name: name },
          app_metadata: { created_by: "radia-server" },
        }),
        `Creating ${name}`,
      )
    ).user;
  }
  const client = createClient(URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { ...noSession, storageKey: `radia-seed-${key}` },
  });
  await must(client.auth.signInWithPassword({ email, password: PASSWORD }), `Logging in as ${name}`);
  const { data: codeRow } = await client.from("personal_codes").select("code").maybeSingle();
  return { key, name, email, id: user.id, client, code: codeRow?.code };
}

const people = {};
for (const p of PEOPLE) people[p.key] = await person(p);
const you = people.you;

// Friends (add_friend does nothing new if they already are).
for (const key of FRIENDS) await must(you.client.rpc("add_friend", { p_code: people[key].code }), `Befriending ${key}`);

// The group, made once.
const { data: existingGroups } = await you.client.from("groups").select("id, invite_code").eq("name", GROUP.name);
let group = existingGroups?.[0];
if (!group) {
  const id = await must(you.client.rpc("create_group", { p_name: GROUP.name }), "Creating the group");
  group = await must(admin.from("groups").select("id, invite_code").eq("id", id).single(), "Reading the group");
}
for (const key of GROUP.members) {
  await must(people[key].client.rpc("join_group", { p_code: group.invite_code }), `${key} joining the group`);
}

// Picks: three revealed weeks for most people, plus the upcoming reveal for some.
const latest = latestReveal();
const upcoming = new Date(latest.getTime() + WEEK);
const rows = [];
PEOPLE.forEach(({ key }, i) => {
  for (let week = 0; week < 3; week++) {
    if ((i + week) % 4 === 3) continue; // people sometimes skip a week
    rows.push({ ...pick(new Date(latest.getTime() - week * WEEK), i + week, week === 0 ? "On repeat this week" : null), user_id: people[key].id });
  }
});
await must(admin.from("picks").upsert(rows, { onConflict: "user_id,reveal_at", ignoreDuplicates: true }), "Adding revealed picks");
for (const key of ["alex", "jordan", "morgan"]) {
  await must(
    people[key].client.from("picks").upsert(pick(upcoming, key.length, "Locked in early"), { onConflict: "user_id,reveal_at", ignoreDuplicates: true }),
    `${key}'s upcoming pick`,
  );
}

// A few likes and comments on this week's picks.
const { data: thisWeek } = await admin
  .from("picks")
  .select("id, user_id")
  .eq("reveal_at", latest.toISOString())
  .in("user_id", [people.alex.id, people.jordan.id]);
for (const p of thisWeek ?? []) {
  await you.client.from("likes").upsert({ pick_id: p.id, user_id: you.id }, { onConflict: "pick_id,user_id", ignoreDuplicates: true });
}
const { count } = await admin.from("comments").select("id", { count: "exact", head: true }).in("pick_id", (thisWeek ?? []).map((p) => p.id));
if (!count && thisWeek?.[0]) {
  await must(you.client.from("comments").insert({ pick_id: thisWeek[0].id, body: "Great pick!" }), "Adding a comment");
}

console.log(`Seeded your local Supabase: ${PEOPLE.length} people, the "${GROUP.name}" group, ${rows.length} revealed picks.`);
console.log(`Log in at http://127.0.0.1:3000 as ${you.email} (password "${PASSWORD}").`);
console.log("Studio (to browse the tables): http://127.0.0.1:54323");
