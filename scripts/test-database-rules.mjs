// Checks Radia's database privacy rules against a real Supabase project.
//
// It makes two temporary test accounts ("Test A" and "Test B"), tries the
// things the rules should allow and block, then deletes the test accounts and
// their picks again, even if a check fails. Nothing else is changed.
//
// Run it with: npm run test:db          (the TEST database, like npm run dev)
//         or:  npm run test:db -- --live (the live database)

import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";

// Same priority as `npm run dev`: .env.development.local (the test database)
// wins over .env.local (the live one), unless --live is given.
function readEnvFile(name) {
  const file = fileURLToPath(new URL(`../${name}`, import.meta.url));
  return existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
}
const liveEnv = readEnvFile(".env.local");
const env = process.argv.includes("--live")
  ? liveEnv
  : { ...liveEnv, ...readEnvFile(".env.development.local") };

const SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
const PUBLISHABLE_KEY = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const SECRET_KEY = env.SUPABASE_SECRET_KEY;
if (!SUPABASE_URL || !PUBLISHABLE_KEY || !SECRET_KEY) {
  console.error("The Supabase settings are missing from .env.development.local or .env.local.");
  process.exit(1);
}
console.log(
  `Checking the ${SUPABASE_URL === liveEnv.NEXT_PUBLIC_SUPABASE_URL ? "LIVE" : "TEST"} database.\n`,
);

// Test accounts share this prefix, so leftovers from an interrupted run can be
// found and removed at the start of the next one.
const TEST_EMAIL_PREFIX = "radia-db-test-";
const TEST_EMAIL_DOMAIN = "example.com";
const DAY = 24 * 60 * 60 * 1000;
const runId = randomBytes(3).toString("hex");

const noSession = { persistSession: false, autoRefreshToken: false };
const admin = createClient(SUPABASE_URL, SECRET_KEY, { auth: noSession });
const loggedOut = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
  auth: { ...noSession, storageKey: "radia-db-test-logged-out" },
});

const createdUserIds = [];
let failures = 0;
let clockOffset = 0;

function check(description, passed, detail) {
  const extra = !passed && detail ? ` (${detail})` : "";
  console.log(`  ${passed ? "PASS" : "FAIL"}  ${description}${extra}`);
  if (!passed) failures += 1;
}

// The database decides what "now" is, so allow for this computer's clock being
// a little out compared with the server's.
function serverNow() {
  return Date.now() + clockOffset;
}

async function measureClockOffset() {
  const before = Date.now();
  const response = await fetch(`${SUPABASE_URL}/auth/v1/health`, {
    headers: { apikey: PUBLISHABLE_KEY },
  });
  const after = Date.now();
  const serverTime = Date.parse(response.headers.get("date") ?? "");
  // The server's clock is only given to the second, so aim for the middle of it.
  return Number.isNaN(serverTime) ? 0 : serverTime + 500 - (before + after) / 2;
}

async function removeLeftoverTestAccounts() {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw new Error(`Couldn't list accounts: ${error.message}`);
  const leftovers = data.users.filter(
    (user) =>
      user.email?.startsWith(TEST_EMAIL_PREFIX) && user.email.endsWith(`@${TEST_EMAIL_DOMAIN}`),
  );
  for (const user of leftovers) await admin.auth.admin.deleteUser(user.id);
  if (leftovers.length > 0) {
    console.log(`Removed ${leftovers.length} test account(s) left over from an earlier run.`);
  }
}

async function createTestPerson(label) {
  const email = `${TEST_EMAIL_PREFIX}${runId}-${label.toLowerCase()}@${TEST_EMAIL_DOMAIN}`;
  const password = randomBytes(24).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: `Test ${label}` },
  });
  if (error) throw new Error(`Couldn't create test account ${label}: ${error.message}`);
  createdUserIds.push(data.user.id);

  const client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { ...noSession, storageKey: `radia-db-test-${label}` },
  });
  const { error: logInError } = await client.auth.signInWithPassword({ email, password });
  if (logInError) throw new Error(`Couldn't log in as test account ${label}: ${logInError.message}`);
  return { id: data.user.id, client };
}

function testPick(revealAt, changes = {}) {
  return {
    reveal_at: revealAt.toISOString(),
    spotify_track_id: "TestTrack0000000000001",
    track_name: "Test song",
    artist_name: "Test artist",
    album_name: "Test album",
    album_art_url: "https://i.scdn.co/image/test",
    spotify_url: "https://open.spotify.com/track/TestTrack0000000000001",
    caption: "A test caption",
    ...changes,
  };
}

async function canSee(client, pickId) {
  const { data, error } = await client.from("picks").select("id").eq("id", pickId);
  return !error && data.length === 1;
}

// Reads a pick as the server (ignoring the rules), to see what really happened.
async function actualPick(pickId) {
  const { data } = await admin.from("picks").select("*").eq("id", pickId).maybeSingle();
  return data;
}

async function actualName(userId) {
  const { data } = await admin.from("profiles").select("display_name").eq("id", userId).maybeSingle();
  return data?.display_name ?? null;
}

async function run() {
  clockOffset = await measureClockOffset();
  if (Math.abs(clockOffset) > 5000) {
    console.log(`Note: this computer's clock is ${Math.round(clockOffset / 1000)}s out; allowing for it.`);
  }
  await removeLeftoverTestAccounts();

  console.log("Creating two temporary test accounts…");
  const a = await createTestPerson("A");
  const b = await createTestPerson("B");

  console.log("\nProfiles");
  check(
    "A profile is made automatically, with the name given at sign-up",
    (await actualName(a.id)) === "Test A" && (await actualName(b.id)) === "Test B",
  );
  {
    const { data, error } = await a.client.from("profiles").select("id").eq("id", b.id);
    check("Signed-in people can see other people's profiles", !error && data.length === 1, error?.message);
  }
  {
    const { data, error } = await loggedOut.from("profiles").select("id");
    check("Logged-out visitors can't see any profiles", Boolean(error) || data.length === 0);
  }
  {
    const { data, error } = await a.client
      .from("profiles")
      .update({ display_name: "Renamed A" })
      .eq("id", a.id)
      .select();
    check("People can change their own name", !error && data.length === 1, error?.message);
  }
  {
    await b.client.from("profiles").update({ display_name: "Hacked" }).eq("id", a.id);
    check("People can't change someone else's name", (await actualName(a.id)) === "Renamed A");
  }
  {
    const { error } = await a.client.from("profiles").update({ display_name: "   " }).eq("id", a.id);
    check("A blank name is refused", Boolean(error));
  }
  {
    const { error } = await a.client
      .from("profiles")
      .update({ avatar_url: "https://example.com/photo.png" })
      .eq("id", a.id);
    check("People can't set a photo link directly (uploads come later)", Boolean(error));
  }
  {
    const { error } = await a.client.from("profiles").insert({ id: randomUUID(), display_name: "Fake" });
    check("People can't create extra profiles", Boolean(error));
  }
  {
    await a.client.from("profiles").delete().eq("id", b.id);
    check("People can't delete profiles", (await actualName(b.id)) === "Test B");
  }

  console.log("\nPicks before the reveal");
  const nextWeek = new Date(serverNow() + 7 * DAY);
  const { data: saved, error: saveError } = await a.client
    .from("picks")
    .insert(testPick(nextWeek))
    .select()
    .single();
  check("People can save a pick for the upcoming reveal", !saveError && Boolean(saved), saveError?.message);
  if (!saved) throw new Error("Can't carry on without a saved pick.");
  const pickId = saved.id;

  check("People can see their own pick before the reveal", await canSee(a.client, pickId));
  check("Nobody else can see it before the reveal", !(await canSee(b.client, pickId)));
  {
    const { count, error } = await b.client
      .from("picks")
      .select("*", { count: "exact", head: true })
      .eq("user_id", a.id);
    check("Nobody else can even count it", !error && count === 0, error?.message ?? `counted ${count}`);
  }
  check("Logged-out visitors can't see it", !(await canSee(loggedOut, pickId)));
  {
    await b.client.from("picks").update({ caption: "Hacked" }).eq("id", pickId);
    check("Nobody else can change it", (await actualPick(pickId))?.caption === "A test caption");
  }
  {
    await b.client.from("picks").delete().eq("id", pickId);
    check("Nobody else can remove it", Boolean(await actualPick(pickId)));
  }
  {
    const { error } = await b.client.from("picks").insert({ ...testPick(nextWeek), user_id: a.id });
    check("Nobody can save a pick in someone else's name", Boolean(error));
  }
  {
    const { error } = await loggedOut.from("picks").insert(testPick(nextWeek));
    check("Logged-out visitors can't save picks", Boolean(error));
  }
  {
    const { error } = await a.client.from("picks").insert(testPick(new Date(serverNow() - DAY)));
    check("Nobody can save a pick for a reveal that has already happened", Boolean(error));
  }
  {
    const { error } = await a.client.from("picks").insert(testPick(nextWeek, { track_name: "Second song" }));
    check("Only one pick per person per reveal", error?.code === "23505", error?.code ?? "it was saved");
  }
  {
    const { data, error } = await a.client
      .from("picks")
      .upsert(testPick(nextWeek, { track_name: "Changed song", caption: "Changed my mind" }), {
        onConflict: "user_id,reveal_at",
      })
      .select();
    const row = await actualPick(pickId);
    check(
      "People can change their pick before the reveal (same pick, updated)",
      !error &&
        data?.length === 1 &&
        data[0].id === pickId &&
        row?.track_name === "Changed song" &&
        Date.parse(row.updated_at) > Date.parse(row.created_at),
      error?.message,
    );
  }
  {
    const { error } = await a.client.from("picks").update({ caption: "x".repeat(151) }).eq("id", pickId);
    check("Captions over 150 characters are refused", error?.code === "23514", error?.code ?? "it was saved");
  }
  {
    const { error } = await a.client.from("picks").update({ caption: "x".repeat(150) }).eq("id", pickId);
    check("Captions of exactly 150 characters are fine", !error, error?.message);
  }
  {
    const { error } = await a.client
      .from("picks")
      .update({ spotify_url: "https://example.com/track/TestTrack0000000000001" })
      .eq("id", pickId);
    check("The Spotify link must really go to Spotify", error?.code === "23514", error?.code ?? "it was saved");
  }
  {
    const { error } = await a.client
      .from("picks")
      .update({ album_art_url: "https://example.com/cover.jpg" })
      .eq("id", pickId);
    check("Album art must come from Spotify", error?.code === "23514", error?.code ?? "it was saved");
  }
  {
    const { error } = await a.client
      .from("picks")
      .update({ reveal_at: new Date(serverNow() - DAY).toISOString() })
      .eq("id", pickId);
    check("Nobody can move a pick's reveal into the past", Boolean(error));
  }

  console.log("\nPicks after the reveal");
  // People can't backdate picks (checked above), so the server adds this one.
  const { data: revealed, error: revealedError } = await admin
    .from("picks")
    .insert({ ...testPick(new Date(serverNow() - 7 * DAY)), user_id: a.id })
    .select()
    .single();
  if (revealedError) throw new Error(`Couldn't add a revealed test pick: ${revealedError.message}`);
  check("Everyone can see a pick once its reveal time has passed", await canSee(b.client, revealed.id));
  check("Logged-out visitors still can't see it", !(await canSee(loggedOut, revealed.id)));
  {
    await a.client.from("picks").update({ caption: "Edited after the reveal" }).eq("id", revealed.id);
    check("After the reveal, even the owner can't change it", (await actualPick(revealed.id))?.caption === "A test caption");
  }
  {
    await a.client.from("picks").delete().eq("id", revealed.id);
    check("After the reveal, even the owner can't remove it", Boolean(await actualPick(revealed.id)));
  }

  console.log("\nComments");
  {
    const { error } = await b.client.from("comments").insert({ pick_id: pickId, body: "Too early!" });
    check("Nobody can comment on a pick before its reveal", Boolean(error));
  }
  const { data: bComment, error: bCommentError } = await b.client
    .from("comments")
    .insert({ pick_id: revealed.id, body: "Great pick!" })
    .select()
    .single();
  check("People can comment on a revealed pick", !bCommentError && Boolean(bComment), bCommentError?.message);
  if (!bComment) throw new Error("Can't carry on without a comment.");
  {
    const { data, error } = await a.client.from("comments").select("body").eq("pick_id", revealed.id);
    check(
      "Everyone signed in can read comments on revealed picks",
      !error && data.length === 1 && data[0].body === "Great pick!",
      error?.message,
    );
  }
  {
    const { data, error } = await loggedOut.from("comments").select("id");
    check("Logged-out visitors can't read comments", Boolean(error) || data.length === 0);
  }
  {
    const { error } = await b.client
      .from("comments")
      .insert({ pick_id: revealed.id, user_id: a.id, body: "Pretending to be A" });
    check("Nobody can comment in someone else's name", Boolean(error));
  }
  {
    const { error } = await b.client.from("comments").insert({ pick_id: revealed.id, body: "x".repeat(501) });
    check("Comments over 500 characters are refused", error?.code === "23514", error?.code ?? "it was saved");
  }
  {
    const { error } = await b.client.from("comments").insert({ pick_id: revealed.id, body: " \n\t " });
    check("Blank comments are refused", error?.code === "23514", error?.code ?? "it was saved");
  }
  {
    await b.client.from("comments").update({ body: "Edited" }).eq("id", bComment.id);
    const { data: row } = await admin.from("comments").select("body").eq("id", bComment.id).single();
    check("Comments can't be edited", row?.body === "Great pick!", row?.body);
  }
  const c = await createTestPerson("C");
  {
    await c.client.from("comments").delete().eq("id", bComment.id);
    const { data: still } = await admin.from("comments").select("id").eq("id", bComment.id).maybeSingle();
    check("Nobody else can delete someone's comment", Boolean(still));
  }
  {
    const { data, error } = await b.client.from("comments").delete().eq("id", bComment.id).select();
    check("People can delete their own comments", !error && data.length === 1, error?.message);
  }
  {
    const { data: cComment } = await c.client
      .from("comments")
      .insert({ pick_id: revealed.id, body: "Not very nice" })
      .select()
      .single();
    const { data, error } = await a.client.from("comments").delete().eq("id", cComment?.id).select();
    check("The person whose pick it is can remove comments on it", !error && data?.length === 1, error?.message);
  }
  {
    const { data: cComment } = await c.client
      .from("comments")
      .insert({ pick_id: revealed.id, body: "Goodbye" })
      .select()
      .single();
    await admin.auth.admin.deleteUser(c.id);
    createdUserIds.splice(createdUserIds.indexOf(c.id), 1);
    const { data: gone } = await admin.from("comments").select("id").eq("id", cComment?.id).maybeSingle();
    check("Deleting an account deletes that person's comments", Boolean(cComment) && gone === null);
  }

  console.log("\nProfile photos");
  const photo = () => new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
  const photos = (client) => client.storage.from("avatars");
  const aPath = `${a.id}/${randomUUID()}.jpg`;
  {
    const { error } = await photos(a.client).upload(aPath, photo(), { contentType: "image/jpeg" });
    check("People can upload a photo to their own folder", !error, error?.message);
  }
  {
    const { error } = await photos(b.client).upload(`${a.id}/${randomUUID()}.jpg`, photo(), {
      contentType: "image/jpeg",
    });
    check("Nobody can upload into someone else's folder", Boolean(error));
  }
  {
    const { data, error } = await photos(b.client).download(aPath);
    check("Signed-in people can see each other's photos", !error && data?.size === 4, error?.message);
  }
  {
    const { data, error } = await photos(loggedOut).download(aPath);
    check("Logged-out visitors can't see photos", Boolean(error) || !data);
  }
  {
    const { error } = await photos(loggedOut).upload(`${a.id}/${randomUUID()}.jpg`, photo(), {
      contentType: "image/jpeg",
    });
    check("Logged-out visitors can't upload photos", Boolean(error));
  }
  {
    const { error } = await photos(a.client).upload(
      `${a.id}/${randomUUID()}.jpg`,
      new Blob(["<script>alert(1)</script>"], { type: "text/html" }),
      { contentType: "text/html" },
    );
    check("Only images can be uploaded", Boolean(error));
  }
  {
    const { data, error } = await a.client
      .from("profiles")
      .update({ avatar_url: aPath })
      .eq("id", a.id)
      .select();
    check("People can set their own photo", !error && data.length === 1, error?.message);
  }
  {
    const { error } = await a.client
      .from("profiles")
      .update({ avatar_url: `${b.id}/${randomUUID()}.jpg` })
      .eq("id", a.id);
    check("People can't use a photo from someone else's folder", error?.code === "23514", error?.code ?? "it was saved");
  }
  {
    const { error } = await a.client
      .from("profiles")
      .update({ avatar_url: "https://example.com/me.jpg" })
      .eq("id", a.id);
    check("People can't use an outside link as their photo", error?.code === "23514", error?.code ?? "it was saved");
  }
  {
    await b.client.from("profiles").update({ avatar_url: null }).eq("id", a.id);
    const { data } = await admin.from("profiles").select("avatar_url").eq("id", a.id).single();
    check("Nobody can change someone else's photo", data?.avatar_url === aPath);
  }
  {
    await photos(b.client).remove([aPath]);
    const { data } = await photos(admin).list(a.id);
    check("Nobody can delete someone else's photo", (data ?? []).some((file) => aPath.endsWith(file.name)));
  }
  {
    const { error } = await photos(a.client).remove([aPath]);
    const { data } = await photos(admin).list(a.id);
    check("People can delete their own photo", !error && (data ?? []).length === 0, error?.message);
  }

  console.log("\nA live reveal (takes about 20 seconds)");
  const soon = new Date(Math.ceil((serverNow() + 15_000) / 1000) * 1000);
  const { data: live, error: liveError } = await a.client
    .from("picks")
    .insert(testPick(soon, { caption: "Live reveal test" }))
    .select()
    .single();
  check("A pick due to be revealed in 15 seconds is saved", !liveError && Boolean(live), liveError?.message);
  if (live) {
    check("Before its reveal time, others can't see it", !(await canSee(b.client, live.id)));
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, soon.getTime() + 3000 - serverNow())));
    check("Once its reveal time passes, others can see it", await canSee(b.client, live.id));
    await a.client.from("picks").update({ caption: "Too late" }).eq("id", live.id);
    check("...and it's locked for the owner", (await actualPick(live.id))?.caption === "Live reveal test");
  }
}

async function cleanUp() {
  for (const id of createdUserIds) {
    // Photos aren't removed with the account, so delete them first.
    const { data: files } = await admin.storage.from("avatars").list(id);
    if (files?.length) {
      await admin.storage.from("avatars").remove(files.map((file) => `${id}/${file.name}`));
    }
  }
  for (const id of createdUserIds) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) console.log(`Couldn't delete test account ${id}: ${error.message}`);
  }
  if (createdUserIds.length === 0) return;
  const { count: profilesLeft } = await admin
    .from("profiles")
    .select("*", { count: "exact", head: true })
    .in("id", createdUserIds);
  const { count: picksLeft } = await admin
    .from("picks")
    .select("*", { count: "exact", head: true })
    .in("user_id", createdUserIds);
  console.log(
    `\nTidied up: test accounts deleted (profiles left: ${profilesLeft ?? "?"}, picks left: ${picksLeft ?? "?"}).`,
  );
}

try {
  await run();
} catch (error) {
  failures += 1;
  console.log(`\nStopped early: ${error.message}`);
} finally {
  await cleanUp();
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
