// Checks Radia's database privacy rules against a real Supabase project.
//
// It makes temporary test accounts, tries the things the rules should allow
// and block, then deletes the test accounts again (with their picks,
// comments, likes, feedback, photos, friendships, friend requests and groups), even if a
// check fails. On the
// test database it also borrows the app_settings row to check the owner
// switch, the Midweek Mix tracking start (mix_tracking_started_at) and the
// reveal opens one (reveal_tracking_started_at), and puts them back
// afterwards, and adds Midweek Mix prompts ("DB test …"),
// which it removes again. Nothing else is changed.
//
// Run it with: npm run test:db             (this computer's own database, in Docker)
//         or:  npm run test:db -- --shared (the shared TEST project, like npm run dev)
//         or:  npm run test:db -- --live   (the live database)

import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { databaseSettings, liveSettings } from "../../lib/env-files.mjs";

const projectDir = fileURLToPath(new URL("../../..", import.meta.url));
const { weeklyTimesAround } = await import(pathToFileURL(`${projectDir}src/features/reveal/weekly-time.ts`).href);
const { REVEAL_SCHEDULE } = await import(pathToFileURL(`${projectDir}src/config.ts`).href);

// The settings of the database test:db chose. It stops if it wasn't told which
// (see databaseSettings in env-files.mjs).
const liveEnv = liveSettings();
const env = databaseSettings();

const SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
const PUBLISHABLE_KEY = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const SECRET_KEY = env.SUPABASE_SECRET_KEY;
if (!SUPABASE_URL || !PUBLISHABLE_KEY || !SECRET_KEY) {
  console.error("The Supabase settings are missing from .env.development.local or .env.local.");
  process.exit(1);
}
const IS_LIVE = SUPABASE_URL === liveEnv.NEXT_PUBLIC_SUPABASE_URL;
console.log(`Checking the ${IS_LIVE ? "LIVE" : process.env.RADIA_DB_TARGET === "local" ? "LOCAL" : "shared TEST"} database.\n`);

// Test accounts and groups share these prefixes, so leftovers from an
// interrupted run can be found and removed at the start of the next one.
const TEST_EMAIL_PREFIX = "radia-db-test-";
const TEST_EMAIL_DOMAIN = "example.com";
const TEST_GROUP_PREFIX = "DB test";
const TEST_PROMPT_PREFIX = "DB test";
const DAY = 24 * 60 * 60 * 1000;
const CODE_FORMAT = /^[A-HJKMNP-Z2-9]{8}$/;
const COLOURS = ["coral", "tangerine", "amber", "lime", "mint", "sky", "blue", "pink"];
const runId = randomBytes(3).toString("hex");

// Some checks file their records under an old year, picked by the run's id.
// They take Brisbane to be UTC+10 all year, so they skip the years when
// Queensland had daylight saving.
const DAYLIGHT_SAVING_YEARS = [1917, 1942, 1943, 1944, 1971, 1972, 1989, 1990, 1991, 1992];
function oldYear(first, span) {
  const years = Array.from({ length: span }, (_, n) => first + n).filter((year) => !DAYLIGHT_SAVING_YEARS.includes(year));
  return years[parseInt(runId, 16) % years.length];
}

const noSession = { persistSession: false, autoRefreshToken: false };
const admin = createClient(SUPABASE_URL, SECRET_KEY, { auth: noSession });
const loggedOut = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
  auth: { ...noSession, storageKey: "radia-db-test-logged-out" },
});

const createdUserIds = [];
const createdPromptIds = []; // Midweek Mix prompts, removed at the end
let failures = 0;
let clockOffset = 0;
let ownerId = null; // the app owner, who every new account may be friends with
let settingsToRestore = null;
let mixTrackingToRestore; // app_settings.mix_tracking_started_at, while mixMetrics() has moved it
let revealTrackingToRestore; // app_settings.reveal_tracking_started_at, while adminRetention() or adminUserRetention() has moved it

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

async function removeLeftovers() {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw new Error(`Couldn't list accounts: ${error.message}`);
  // Only ones over an hour old: the test project is shared, and newer ones
  // may belong to someone else's run that's still going.
  const anHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const leftovers = data.users.filter(
    (user) =>
      user.email?.startsWith(TEST_EMAIL_PREFIX) &&
      user.email.endsWith(`@${TEST_EMAIL_DOMAIN}`) &&
      user.created_at < anHourAgo,
  );
  for (const user of leftovers) await removePhotos(user.id);
  for (const user of leftovers) await admin.auth.admin.deleteUser(user.id);
  // Groups normally go with their last member, but just in case:
  const { data: groups } = await admin
    .from("groups")
    .select("id")
    .like("name", `${TEST_GROUP_PREFIX}%`)
    .lt("created_at", anHourAgo);
  if (groups?.length) await admin.from("groups").delete().in("id", groups.map((group) => group.id));
  // Midweek Mix prompts, after the accounts: one with answers can't be deleted.
  // (They're only ever made on the test database.)
  let promptsRemoved = 0;
  if (!IS_LIVE) {
    const { data: prompts } = await admin
      .from("mix_prompts")
      .select("id")
      .like("prompt", `${TEST_PROMPT_PREFIX}%`)
      .lt("created_at", anHourAgo);
    promptsRemoved = await removePrompts((prompts ?? []).map((prompt) => prompt.id));
  }
  if (leftovers.length > 0 || groups?.length || promptsRemoved > 0) {
    console.log(
      `Removed ${leftovers.length} test account(s), ${groups?.length ?? 0} test group(s) and ${promptsRemoved} test prompt(s) left over from an earlier run.`,
    );
  }
}

// Deletes Midweek Mix prompts one at a time, so one that can't go doesn't keep
// the others. Returns how many went.
async function removePrompts(ids) {
  let removed = 0;
  for (const id of ids) {
    const { error } = await admin.from("mix_prompts").delete().eq("id", id);
    if (error) console.log(`Couldn't delete test prompt ${id}: ${error.message}`);
    else removed += 1;
  }
  return removed;
}

async function removePhotos(userId) {
  const { data: files } = await admin.storage.from("avatars").list(userId);
  if (files?.length) {
    await admin.storage.from("avatars").remove(files.map((file) => `${userId}/${file.name}`));
  }
}

// Names are unique (ignoring case), so each run's names carry its runId,
// like its email addresses, and two runs or leftovers can't clash. With
// logIn: false it isn't logged in (fewer logins, as Supabase limits them).
async function createTestPerson(label, { name = `Test ${label} ${runId}`, logIn = true } = {}) {
  const email = `${TEST_EMAIL_PREFIX}${runId}-${label.toLowerCase()}@${TEST_EMAIL_DOMAIN}`;
  const password = randomBytes(24).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: name },
    // Marked as made by Radia's server, as signUp does, so the "before user
    // created" hook lets it through.
    app_metadata: { created_by: "radia-server" },
  });
  if (error) throw new Error(`Couldn't create test account ${label}: ${error.message}`);
  createdUserIds.push(data.user.id);
  if (!logIn) return { id: data.user.id, client: null, label, code: null };

  const client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { ...noSession, storageKey: `radia-db-test-${label}` },
  });
  const { error: logInError } = await client.auth.signInWithPassword({ email, password });
  if (logInError) throw new Error(`Couldn't log in as test account ${label}: ${logInError.message}`);
  const { data: codeRow } = await client.from("personal_codes").select("code").maybeSingle();
  return { id: data.user.id, client, label, code: codeRow?.code ?? null };
}

// Deletes a test account part-way through (to check what happens when an
// account goes).
async function deletePerson(person) {
  await removePhotos(person.id);
  await admin.auth.admin.deleteUser(person.id);
  createdUserIds.splice(createdUserIds.indexOf(person.id), 1);
}

// A new Google account, as Supabase makes one after Google's login: its
// app_metadata says Google is its only login, and `name` is its Google name.
// It's made with the secret key and an email address (so leftovers are found
// and removed like the others, and the test can log in as it with a
// password), but nothing in its app_metadata says it has an email login.
// With logIn: false it isn't logged in (fewer logins, as Supabase limits them).
async function createGooglePerson(label, name, { logIn = true } = {}) {
  const email = `${TEST_EMAIL_PREFIX}${runId}-${label.toLowerCase()}@${TEST_EMAIL_DOMAIN}`;
  const password = randomBytes(24).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: name, name },
    app_metadata: { provider: "google", providers: ["google"] },
  });
  if (error) throw new Error(`Couldn't create test Google account ${label}: ${error.message}`);
  createdUserIds.push(data.user.id);
  if (!logIn) return { id: data.user.id, client: null, label };

  const client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { ...noSession, storageKey: `radia-db-test-${label}` },
  });
  const { error: logInError } = await client.auth.signInWithPassword({ email, password });
  if (logInError) throw new Error(`Couldn't log in as test Google account ${label}: ${logInError.message}`);
  return { id: data.user.id, client, label };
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

// A tiny (but real) JPEG, for photo checks.
const tinyPhoto = () => new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
const photos = (client) => client.storage.from("avatars");

const addFriend = (person, code) => person.client.rpc("add_friend", { p_code: code });
const joinGroup = (person, code) => person.client.rpc("join_group", { p_code: code });

async function canSee(client, pickId) {
  const { data, error } = await client.from("picks").select("id").eq("id", pickId);
  return !error && data.length === 1;
}

async function canSeeProfile(client, personId) {
  const { data, error } = await client.from("profiles").select("id").eq("id", personId);
  return !error && data.length === 1;
}

async function canSeePhoto(client, path) {
  const { data, error } = await photos(client).download(path);
  return !error && Boolean(data) && data.size > 0;
}

async function canSeeComment(client, commentId) {
  const { data, error } = await client.from("comments").select("id").eq("id", commentId);
  return !error && data.length === 1;
}

// What really happened, read as the server (ignoring the rules).
async function actualPick(pickId) {
  const { data } = await admin.from("picks").select("*").eq("id", pickId).maybeSingle();
  return data;
}

async function actualName(userId) {
  const { data } = await admin.from("profiles").select("display_name").eq("id", userId).maybeSingle();
  return data?.display_name ?? null;
}

async function friendsOf(personId) {
  const { data } = await admin.from("friendships").select("friend_id").eq("user_id", personId);
  return (data ?? []).map((row) => row.friend_id).filter((id) => id !== ownerId);
}

async function areFriends(personA, personB) {
  return (await friendsOf(personA)).includes(personB) && (await friendsOf(personB)).includes(personA);
}

async function isMember(groupId, personId) {
  const { data } = await admin
    .from("group_members")
    .select("user_id")
    .eq("group_id", groupId)
    .eq("user_id", personId);
  return (data ?? []).length === 1;
}

async function groupRow(groupId) {
  const { data } = await admin.from("groups").select("*").eq("id", groupId).maybeSingle();
  return data;
}

async function run() {
  clockOffset = await measureClockOffset();
  if (Math.abs(clockOffset) > 5000) {
    console.log(`Note: this computer's clock is ${Math.round(clockOffset / 1000)}s out; allowing for it.`);
  }
  await removeLeftovers();
  const { data: settings, error: settingsError } = await admin.from("app_settings").select("*").single();
  if (settingsError) throw new Error(`Couldn't read app_settings: ${settingsError.message}`);
  ownerId = settings.auto_friend_owner ? settings.owner_id : null;
  if (ownerId) console.log("(The owner switch is on, so every test account is also the owner's friend.)");

  console.log("Creating temporary test accounts…");
  const a = await createTestPerson("A");
  const b = await createTestPerson("B");

  console.log("\nProfiles and personal codes");
  check(
    "A profile is made automatically, with the name given at sign-up",
    (await actualName(a.id)) === `Test A ${runId}` && (await actualName(b.id)) === `Test B ${runId}`,
  );
  check(
    "Everyone gets their own personal code: 8 letters and digits",
    CODE_FORMAT.test(a.code ?? "") && CODE_FORMAT.test(b.code ?? "") && a.code !== b.code,
    `${a.code}, ${b.code}`,
  );
  {
    const { data, error } = await b.client.from("personal_codes").select("code").eq("user_id", a.id);
    check("Nobody can read someone else's personal code", !error && data.length === 0, error?.message);
  }
  {
    await a.client.from("personal_codes").update({ code: "AAAAAAAA" }).eq("user_id", a.id);
    const { data } = await admin.from("personal_codes").select("code").eq("user_id", a.id).single();
    check("Nobody can pick their own code", data?.code === a.code);
  }
  check("Strangers can't see each other's profiles", !(await canSeeProfile(b.client, a.id)));
  {
    const { data, error } = await loggedOut.from("profiles").select("id");
    check("Logged-out visitors can't see any profiles", Boolean(error) || data.length === 0);
  }
  {
    const { data, error } = await a.client
      .from("profiles")
      .update({ display_name: `Renamed A ${runId}` })
      .eq("id", a.id)
      .select("id, display_name, avatar_url, created_at");
    check("People can change their own name", !error && data.length === 1, error?.message);
  }
  {
    await b.client.from("profiles").update({ display_name: `Hacked ${runId}` }).eq("id", a.id);
    check("People can't change someone else's name", (await actualName(a.id)) === `Renamed A ${runId}`);
  }
  {
    const { error } = await a.client.from("profiles").update({ display_name: "   " }).eq("id", a.id);
    check("A blank name is refused", Boolean(error));
  }
  {
    const { error } = await a.client.from("profiles").insert({ id: randomUUID(), display_name: `Fake ${runId}` });
    check("People can't create extra profiles", Boolean(error));
  }
  {
    await a.client.from("profiles").delete().eq("id", b.id);
    check("People can't delete profiles", (await actualName(b.id)) === `Test B ${runId}`);
  }

  console.log("\nFriends");
  {
    // Typed loosely: lower case, with a dash in the middle.
    const typed = `${a.code.slice(0, 4)}-${a.code.slice(4)}`.toLowerCase();
    const { data, error } = await addFriend(b, typed);
    check(
      "Entering someone's code makes you friends (even typed in lower case, with a dash)",
      !error && data?.[0]?.status === "added" && data[0].target_id === a.id,
      error?.message ?? data?.[0]?.status,
    );
  }
  check("The friendship goes both ways", await areFriends(a.id, b.id));
  check("Friends can see each other's profiles", await canSeeProfile(a.client, b.id));
  {
    const { data } = await addFriend(a, b.code);
    check("Entering a friend's code again just says you're already friends", data?.[0]?.status === "already");
  }
  {
    const { data } = await addFriend(a, a.code);
    check("Entering your own code is spotted", data?.[0]?.status === "yourself");
  }
  {
    const { data } = await addFriend(a, "ZZZZZZZZ");
    check("A wrong code is turned away", data?.[0]?.status === "not_found");
  }
  {
    const { error } = await a.client.from("friendships").insert({ user_id: a.id, friend_id: randomUUID() });
    check("Nobody can add friendships directly, without a code", Boolean(error));
  }
  {
    const { error } = await loggedOut.rpc("add_friend", { p_code: a.code });
    check("Logged-out visitors can't add friends", Boolean(error));
  }
  const c = await createTestPerson("C");
  {
    const { data: freshCode, error } = await a.client.rpc("new_personal_code");
    const { data: oldTry } = await addFriend(c, a.code);
    const { data: newTry } = await addFriend(c, freshCode);
    check(
      "People can get a new personal code, and the old one stops working",
      !error && CODE_FORMAT.test(freshCode ?? "") && freshCode !== a.code &&
        oldTry?.[0]?.status === "not_found" && newTry?.[0]?.status === "added",
      error?.message,
    );
    a.code = freshCode;
  }
  {
    const { data, error } = await c.client.from("friendships").select("friend_id").eq("user_id", a.id);
    check("Nobody can see someone else's list of friends", !error && data.length === 0, error?.message);
  }

  console.log("\nGroups");
  const k = await createTestPerson("K");
  const j1 = await createTestPerson("J1");
  const j2 = await createTestPerson("J2");
  const z = await createTestPerson("Z");
  const groupName = `${TEST_GROUP_PREFIX} ${runId}`;
  {
    const { error } = await k.client.rpc("create_group", { p_name: "   " });
    check("A group needs a name", Boolean(error));
  }
  {
    const { error } = await k.client.rpc("create_group", { p_name: "x".repeat(31) });
    check("Group names over 30 characters are refused", Boolean(error));
  }
  const { data: groupId, error: createError } = await k.client.rpc("create_group", { p_name: groupName });
  check("Anyone can create a group", !createError && Boolean(groupId), createError?.message);
  if (!groupId) throw new Error("Can't carry on without a group.");
  {
    const group = await groupRow(groupId);
    check(
      "A new group gets a colour and its own invite code",
      COLOURS.includes(group?.colour) && CODE_FORMAT.test(group?.invite_code ?? ""),
      JSON.stringify({ colour: group?.colour, code: group?.invite_code }),
    );
    check("Its creator is in it, as its creator", (await isMember(groupId, k.id)) && group?.created_by === k.id);
  }
  let groupCode = (await groupRow(groupId)).invite_code;
  {
    const { data: seen } = await z.client.from("groups").select("id").eq("id", groupId);
    const { data: members } = await z.client.from("group_members").select("user_id").eq("group_id", groupId);
    check("Outsiders can't see the group, its code or its members", seen?.length === 0 && members?.length === 0);
  }
  {
    const { data } = await z.client.rpc("check_code", { p_code: groupCode });
    check(
      "Checking a code shows what it's for, without joining",
      data?.[0]?.kind === "group" && data[0].target_name === groupName && data[0].member_count === 1 &&
        data[0].status === "new" && !(await isMember(groupId, z.id)),
      JSON.stringify(data),
    );
  }
  {
    const { error } = await z.client.from("group_members").insert({ group_id: groupId, user_id: z.id });
    check("Nobody can join a group without its code", Boolean(error) && !(await isMember(groupId, z.id)));
  }
  {
    const { error } = await z.client
      .from("groups")
      .insert({ name: "Sneaky", colour: "coral", invite_code: "AAAAAAAA" });
    check("Nobody can create groups directly", Boolean(error));
  }
  {
    const { data, error } = await joinGroup(j1, groupCode);
    check(
      "Entering a group's code puts you in it",
      !error && data?.[0]?.status === "joined" && data[0].target_id === groupId && (await isMember(groupId, j1.id)),
      error?.message ?? data?.[0]?.status,
    );
  }
  {
    const { data } = await joinGroup(j1, groupCode);
    check("Entering it again just says you're already in", data?.[0]?.status === "already");
  }
  {
    const { data } = await joinGroup(j1, a.code);
    check("A personal code is spotted when joining a group", data?.[0]?.status === "person_code");
  }
  {
    const { data } = await addFriend(z, groupCode);
    check("A group code is spotted when adding a friend", data?.[0]?.status === "group_code");
  }
  {
    const { data: group } = await j1.client.from("groups").select("invite_code").eq("id", groupId);
    const { data: members } = await j1.client.from("group_members").select("user_id").eq("group_id", groupId);
    check("Members can see the group's code and who's in it", group?.[0]?.invite_code === groupCode && members?.length === 2);
  }
  check("Group members can see each other's profiles", await canSeeProfile(j1.client, k.id));
  {
    await k.client.from("groups").update({ name: "Renamed" }).eq("id", groupId);
    check("Groups can't be changed directly", (await groupRow(groupId))?.name === groupName);
  }
  {
    const { error } = await j1.client.rpc("new_group_code", { p_group_id: groupId });
    check("Only the creator can replace the group's code", Boolean(error) && (await groupRow(groupId))?.invite_code === groupCode);
  }
  {
    const { data: freshCode, error } = await k.client.rpc("new_group_code", { p_group_id: groupId });
    const { data: oldTry } = await joinGroup(j2, groupCode);
    const { data: newTry } = await joinGroup(j2, freshCode);
    check(
      "The creator can replace the code, and the old one stops working",
      !error && CODE_FORMAT.test(freshCode ?? "") && freshCode !== groupCode &&
        oldTry?.[0]?.status === "not_found" && newTry?.[0]?.status === "joined",
      error?.message,
    );
    groupCode = freshCode;
  }
  {
    const { error } = await j1.client.rpc("remove_group_member", { p_group_id: groupId, p_member_id: j2.id });
    check("Only the creator can remove people", Boolean(error) && (await isMember(groupId, j2.id)));
  }
  {
    const { error } = await k.client.rpc("remove_group_member", { p_group_id: groupId, p_member_id: j2.id });
    check("The creator can remove someone", !error && !(await isMember(groupId, j2.id)), error?.message);
  }
  {
    const { data } = await j2.client.from("groups").select("id").eq("id", groupId);
    check("Someone who's been removed can no longer see the group", data?.length === 0);
  }
  {
    const { error } = await k.client.rpc("leave_group", { p_group_id: groupId });
    const group = await groupRow(groupId);
    check(
      "When the creator leaves, the longest-standing member takes over",
      !error && !(await isMember(groupId, k.id)) && group?.created_by === j1.id,
      error?.message,
    );
  }
  {
    const { error } = await j1.client.rpc("leave_group", { p_group_id: groupId });
    check("When the last member leaves, the group is deleted", !error && (await groupRow(groupId)) === null, error?.message);
  }
  {
    const { error } = await loggedOut.rpc("create_group", { p_name: "Nope" });
    check("Logged-out visitors can't create groups", Boolean(error));
  }
  {
    const { data: secondId } = await k.client.rpc("create_group", { p_name: `${groupName} 2` });
    await joinGroup(z, (await groupRow(secondId)).invite_code);
    await deletePerson(k);
    check("If the creator's account is deleted, the next member takes over", (await groupRow(secondId))?.created_by === z.id);
    await deletePerson(z);
    check("If the last member's account is deleted, the group goes too", (await groupRow(secondId)) === null);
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
  check("Not even friends can see it before the reveal", !(await canSee(b.client, pickId)));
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
      .update({ preview_url: "https://example.com/song.m4a" })
      .eq("id", pickId);
    check("A song preview must come from Apple's preview server", error?.code === "23514", error?.code ?? "it was saved");
  }
  {
    const { error } = await a.client
      .from("picks")
      .update({ preview_url: "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/test.m4a" })
      .eq("id", pickId);
    check("A preview from Apple is fine", !error, error?.message);
  }
  for (const colour of ["red", "#FFAA00", "#ffaa0", "#ffaa00; drop table picks"]) {
    const { error } = await a.client.from("picks").update({ album_colour: colour }).eq("id", pickId);
    check(`An album colour must be #rrggbb in small letters (not ${JSON.stringify(colour)})`, error?.code === "23514", error?.code ?? "it was saved");
  }
  {
    const { error } = await a.client.from("picks").update({ album_colour: "#3a86ff" }).eq("id", pickId);
    check("An album colour like #3a86ff is fine", !error, error?.message);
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
  const s = await createTestPerson("S");
  check("Friends can see a pick once its reveal time has passed", await canSee(b.client, revealed.id));
  check("Strangers can't see it, even after the reveal", !(await canSee(s.client, revealed.id)));
  check("Logged-out visitors still can't see it", !(await canSee(loggedOut, revealed.id)));
  {
    await a.client.from("picks").update({ caption: "Edited after the reveal" }).eq("id", revealed.id);
    check("After the reveal, even the owner can't change it", (await actualPick(revealed.id))?.caption === "A test caption");
  }
  {
    await a.client.from("picks").delete().eq("id", revealed.id);
    check("After the reveal, even the owner can't remove it", Boolean(await actualPick(revealed.id)));
  }

  // Early in the run, so these checks are reached even if the test project's
  // login rate limit stops the run later on.
  await songDetails(a, b, s);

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
  check("Friends can comment on a revealed pick", !bCommentError && Boolean(bComment), bCommentError?.message);
  if (!bComment) throw new Error("Can't carry on without a comment.");
  {
    const { data, error } = await a.client.from("comments").select("body").eq("pick_id", revealed.id);
    check(
      "The pick's owner can read the comments on it",
      !error && data.length === 1 && data[0].body === "Great pick!",
      error?.message,
    );
  }
  {
    const { error } = await s.client.from("comments").insert({ pick_id: revealed.id, body: "Hello stranger" });
    check("Strangers can't comment on someone's pick", Boolean(error));
  }
  check("Strangers can't read the comments on it", !(await canSeeComment(s.client, bComment.id)));
  {
    // C is A's friend but not B's.
    const { data: cComment } = await c.client
      .from("comments")
      .insert({ pick_id: revealed.id, body: "From C" })
      .select()
      .single();
    check(
      "Everyone who can see a pick sees every comment on it, connected to the writer or not",
      Boolean(cComment) &&
        (await canSeeComment(a.client, cComment.id)) &&
        (await canSeeComment(b.client, cComment.id)) &&
        (await canSeeComment(c.client, bComment.id)),
    );
    if (cComment) await a.client.from("comments").delete().eq("id", cComment.id);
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
    const d = await createTestPerson("D");
    await addFriend(d, a.code);
    const { data: dComment } = await d.client
      .from("comments")
      .insert({ pick_id: revealed.id, body: "Goodbye" })
      .select()
      .single();
    await deletePerson(d);
    const { data: gone } = await admin.from("comments").select("id").eq("id", dComment?.id).maybeSingle();
    check("Deleting an account deletes that person's comments", Boolean(dComment) && gone === null);
  }

  console.log("\nLikes");
  const likesSeenBy = async (client, pick) => {
    const { data } = await client.from("likes").select("user_id").eq("pick_id", pick);
    return (data ?? []).map((row) => row.user_id).sort();
  };
  const likeRow = async (pick, personId) =>
    (await admin.from("likes").select("*").eq("pick_id", pick).eq("user_id", personId).maybeSingle()).data;
  {
    const { error } = await b.client.from("likes").insert({ pick_id: pickId, user_id: b.id });
    check("Nobody can like a pick before its reveal", Boolean(error));
  }
  {
    const { error } = await b.client.from("likes").insert({ pick_id: revealed.id, user_id: b.id });
    check("Friends can like a revealed pick", !error, error?.message);
  }
  {
    const { error } = await b.client.from("likes").insert({ pick_id: revealed.id, user_id: b.id });
    check("One like per person per pick", error?.code === "23505", error?.code ?? "it was saved twice");
  }
  {
    const { error } = await a.client.from("likes").insert({ pick_id: revealed.id, user_id: a.id });
    check("Nobody can like their own pick", Boolean(error) && !(await likeRow(revealed.id, a.id)));
  }
  {
    const { error } = await s.client.from("likes").insert({ pick_id: revealed.id, user_id: s.id });
    check("Strangers can't like someone's pick", Boolean(error));
  }
  {
    const { error } = await b.client.from("likes").insert({ pick_id: revealed.id, user_id: c.id });
    check("Nobody can like in someone else's name", Boolean(error) && !(await likeRow(revealed.id, c.id)));
  }
  {
    // C is A's friend but not B's.
    const { error } = await c.client.from("likes").insert({ pick_id: revealed.id, user_id: c.id });
    check(
      "Everyone who can see a pick sees every like on it, connected to the liker or not",
      !error &&
        JSON.stringify(await likesSeenBy(b.client, revealed.id)) === JSON.stringify([b.id, c.id].sort()) &&
        JSON.stringify(await likesSeenBy(c.client, revealed.id)) === JSON.stringify([b.id, c.id].sort()),
      error?.message,
    );
    check(
      "The person whose pick it is sees everyone who liked it",
      JSON.stringify(await likesSeenBy(a.client, revealed.id)) === JSON.stringify([b.id, c.id].sort()),
    );
  }
  check("Strangers can't see the likes on it", (await likesSeenBy(s.client, revealed.id)).length === 0);
  {
    const { data, error } = await loggedOut.from("likes").select("user_id");
    check("Logged-out visitors can't read likes", Boolean(error) || data.length === 0);
  }
  {
    await b.client
      .from("likes")
      .update({ created_at: new Date(0).toISOString() })
      .eq("pick_id", revealed.id)
      .eq("user_id", b.id);
    const row = await likeRow(revealed.id, b.id);
    check("Likes can't be changed", Boolean(row) && Date.parse(row.created_at) > 0, row?.created_at);
  }
  {
    await c.client.from("likes").delete().eq("pick_id", revealed.id).eq("user_id", b.id);
    await a.client.from("likes").delete().eq("pick_id", revealed.id).eq("user_id", b.id);
    check("Nobody else can remove someone's like, not even the pick's owner", Boolean(await likeRow(revealed.id, b.id)));
  }
  {
    const { data, error } = await b.client.from("likes").delete().eq("pick_id", revealed.id).eq("user_id", b.id).select();
    check(
      "People can unlike (remove their own like)",
      !error && data.length === 1 && !(await likeRow(revealed.id, b.id)),
      error?.message,
    );
  }
  {
    const liker = await createTestPerson("Liker");
    await addFriend(liker, a.code);
    const { error } = await liker.client.from("likes").insert({ pick_id: revealed.id, user_id: liker.id });
    await deletePerson(liker);
    check("Deleting an account deletes that person's likes", !error && !(await likeRow(revealed.id, liker.id)), error?.message);
  }

  console.log("\nProfile photos");
  const aPath = `${a.id}/${randomUUID()}.jpg`;
  {
    const { error } = await photos(a.client).upload(aPath, tinyPhoto(), { contentType: "image/jpeg" });
    check("People can upload a photo to their own folder", !error, error?.message);
  }
  {
    const { error } = await photos(b.client).upload(`${a.id}/${randomUUID()}.jpg`, tinyPhoto(), {
      contentType: "image/jpeg",
    });
    check("Nobody can upload into someone else's folder", Boolean(error));
  }
  check("Friends can see each other's photos", await canSeePhoto(b.client, aPath));
  check("Strangers can't see a photo that isn't someone's profile photo", !(await canSeePhoto(s.client, aPath)));
  check("Logged-out visitors can't see photos", !(await canSeePhoto(loggedOut, aPath)));
  {
    const { error } = await photos(loggedOut).upload(`${a.id}/${randomUUID()}.jpg`, tinyPhoto(), {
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
      .select("id, display_name, avatar_url, created_at");
    check("People can set their own photo", !error && data.length === 1, error?.message);
  }
  // Since Stage 5, search results and friend requests show profile photos.
  check("Once it's their profile photo, anyone signed in can see it", await canSeePhoto(s.client, aPath));
  check("...but logged-out visitors still can't", !(await canSeePhoto(loggedOut, aPath)));
  {
    const otherPath = `${a.id}/${randomUUID()}.jpg`;
    await photos(a.client).upload(otherPath, tinyPhoto(), { contentType: "image/jpeg" });
    check(
      "Someone's other photos stay private to their people",
      !(await canSeePhoto(s.client, otherPath)) && (await canSeePhoto(b.client, otherPath)),
    );
    await photos(a.client).remove([otherPath]);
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

  const seeing = await whoCanSeeWhat();
  await openReactions(seeing);
  if (IS_LIVE) {
    console.log("\nMidweek Mix: skipped on the live database (everyone signed in could read its test prompts).");
  } else {
    await midweekMix(seeing);
    await mixLikes(seeing);
    await mixReplies(seeing);
    await mixGifComments(seeing);
  }
  await preferences(seeing);
  await signUpCodes(a);
  await whoCreatesAccounts(a);
  await passwordResets(a);
  await findingFriends();
  await uniqueDisplayNames();
  await notifications();
  await commentNotificationSwitch(seeing);
  await mixNotificationSwitch(seeing);
  await commentReplies(seeing);
  await gifComments(seeing);
  await streaks();
  await groupStreaks();
  await lockIns();
  await friendLockIns();
  await songPickCounts(seeing);
  await listenCounts(seeing);
  await postCounts(seeing);
  await adminCentre(seeing);
  const figures = await adminFigures(seeing);
  await playbacks(seeing, figures);
  await spotifyOpens(seeing, figures);
  await suggestionFriends(seeing, figures);
  await gifCommentCounts(seeing, figures);
  await adminChurn(seeing, figures);
  await usageHeatmap(seeing, figures);
  if (IS_LIVE) {
    console.log("\nRetention: skipped on the live database (it moves the real tracking start for a moment).");
  } else {
    await adminRetention(seeing, figures);
    await adminUserRetention(seeing, figures);
    await reportingHidden(seeing);
  }
  await adminNotificationStats(seeing, figures);
  await feedback(seeing, figures);
  // Before adminPerformance(), which takes Boss out of admins at the end.
  if (IS_LIVE) {
    console.log("\nMidweek Mix metrics: skipped on the live database (everyone signed in could read its test prompts).");
  } else {
    await mixMetrics(seeing, figures);
    await mixSchedule(seeing, figures);
  }
  await goldenRecords(seeing, figures);
  if (IS_LIVE) {
    console.log("\nRadia Agents: skipped on the live database (it would use up the real month's spending for a moment).");
  } else {
    await radiaAgents(seeing, figures);
  }
  await adminPerformance(seeing, figures);
  await addingFriendsToGroups(seeing);
  await friendSuggestions();
  await reminderFriends(seeing);
  if (IS_LIVE) {
    console.log("\nThe owner switch: skipped on the live database (it's Lewis's real setting).");
  } else {
    await ownerSwitch(settings);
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
    check("Before its reveal time, friends can't see it", !(await canSee(b.client, live.id)));
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, soon.getTime() + 3000 - serverNow())));
    check("Once its reveal time passes, friends can see it", await canSee(b.client, live.id));
    check("...but strangers still can't", !(await canSee(s.client, live.id)));
    await a.client.from("picks").update({ caption: "Too late" }).eq("id", live.id);
    check("...and it's locked for the owner", (await actualPick(live.id))?.caption === "Live reveal test");
  }
}

// Adding friends straight to a group: friends_to_add(), add_friends_to_group(),
// the "Friends can add me to groups" setting, unseen_group_adds and the
// notification's switch. It reuses whoCanSeeWhat()'s people (Sam and the friend
// are friends; the group-mate only shares a group with Sam), in two groups of
// its own, deleted at the end.
async function addingFriendsToGroups(seeing) {
  console.log("\nAdding friends to groups");
  const made = { groups: [] };
  try {
    await addingFriendsToGroupsChecks(seeing, made);
  } catch (error) {
    check("The checks on adding friends to groups ran to the end", false, error.message);
  }
  if (made.groups.length > 0) await admin.from("groups").delete().in("id", made.groups);
  // In case they stopped halfway.
  await seeing.friend.client.rpc("remove_friend", { p_friend_id: seeing.stranger.id });
  await seeing.friend.client.rpc("set_my_preference", { key: "friendsCanAddToGroups", value: true });
}

async function addingFriendsToGroupsChecks(seeing, made) {
  const { sam, friend, groupMate: mate, stranger } = seeing;
  const SETTING = "friendsCanAddToGroups";
  const why = (error) => (error ? `${error.code}: ${error.message}` : "no error");
  const add = async (client, group, people) => {
    const { data, error } = await client.rpc("add_friends_to_group", { p_group_id: group, p_friend_ids: people.map((person) => person.id ?? person) });
    return { error, ids: (data ?? []).map((row) => row.added_id).sort() };
  };
  const list = async (client, group) => {
    const { data, error } = await client.rpc("friends_to_add", { p_group_id: group });
    return { error, rows: data ?? [], find: (person) => data?.find((row) => row.person_id === person.id) };
  };
  const only = (found, ...people) => isDeepStrictEqual(found, people.map((person) => person.id).sort());
  const newGroup = async (label) => {
    const { data, error } = await sam.client.rpc("create_group", { p_name: `${TEST_GROUP_PREFIX} ${runId} ${label}` });
    if (error) throw new Error(`Couldn't create a group: ${error.message}`);
    made.groups.push(data);
    return data;
  };
  const unseen = async (client) => (await client.from("unseen_group_adds").select("group_id, user_id")).data ?? [];
  const stored = async (group) => ((await admin.from("unseen_group_adds").select("user_id").eq("group_id", group)).data ?? []).map((row) => row.user_id).sort();
  const group = await newGroup("Add");

  // --- The list ------------------------------------------------------------------------------
  {
    const { error, rows, find } = await list(sam.client, group);
    check("Your list of friends to add has your friends, who can be added unless they've said no", !error && find(friend)?.can_add === true, why(error));
    check("...but not someone who only shares a group with you, a stranger or yourself", ![mate, stranger, sam].some(find), JSON.stringify(rows.map((row) => row.person_name)));
    check(
      "...and holds only their ID, name, photo and whether they can be added",
      rows.length > 0 && rows.every((row) => isDeepStrictEqual(Object.keys(row).sort(), ["can_add", "person_id", "person_name", "person_photo"])),
    );
  }
  {
    const answers = [["a friend", friend.client], ["a stranger", stranger.client], ["a logged-out visitor", loggedOut]];
    const wrong = [];
    for (const [who, client] of answers) {
      const seen = await list(client, group);
      const added = await add(client, group, [sam, friend, mate]);
      if (seen.error?.code !== "42501" || added.error?.code !== "42501") wrong.push(`${who}: ${why(seen.error)}; ${why(added.error)}`);
    }
    check("Nobody outside a group can see its list or add anyone to it, themselves included (42501)", wrong.length === 0 && !(await isMember(group, friend.id)), wrong.join("; "));
  }

  // --- Adding --------------------------------------------------------------------------------
  {
    const { error, ids } = await add(sam.client, group, [mate, stranger, randomUUID()]);
    check(
      "You can't add someone who isn't your friend, even if you share another group",
      !error && ids.length === 0 && !(await isMember(group, mate.id)) && !(await isMember(group, stranger.id)),
      why(error),
    );
  }
  check("Before they're added, a friend can't see the group", ((await friend.client.from("groups").select("id").eq("id", group)).data ?? []).length === 0);
  {
    const { error, ids } = await add(sam.client, group, [friend, stranger, friend]);
    check("You can add a friend, who's in straight away; anyone else asked for is left out", !error && only(ids, friend) && (await isMember(group, friend.id)) && !(await isMember(group, stranger.id)), why(error));
    check("...and they can see the group", ((await friend.client.from("groups").select("id").eq("id", group)).data ?? []).length === 1);
    check("...and aren't in your list any more", !(await list(sam.client, group)).find(friend));
  }
  {
    const { error, ids } = await add(sam.client, group, [friend]);
    check("Adding someone who's already in changes nothing, and says nobody was added", !error && ids.length === 0, why(error));
  }
  {
    // The friend, who didn't make the group, adds a friend of their own.
    await addFriend(stranger, friend.code);
    const { error, ids } = await add(friend.client, group, [stranger]);
    check("Any member can add their own friends, not just the creator", !error && only(ids, stranger) && (await isMember(group, stranger.id)), why(error));
    await stranger.client.rpc("leave_group", { p_group_id: group });
    await friend.client.rpc("remove_friend", { p_friend_id: stranger.id });
  }

  // --- New, until it's opened -----------------------------------------------------------------
  {
    const [theirs, adders, outsiders] = [await unseen(friend.client), await unseen(sam.client), await unseen(stranger.client)];
    check("A group you've been added to is marked new for you", theirs.some((row) => row.group_id === group && row.user_id === friend.id), JSON.stringify(theirs));
    check("...and nobody else can see that you haven't opened it", ![...adders, ...outsiders].some((row) => row.group_id === group), JSON.stringify([adders, outsiders]));
    const { error } = await loggedOut.from("unseen_group_adds").select("group_id");
    check("...nor can a logged-out visitor", Boolean(error), why(error));
  }
  {
    await sam.client.from("unseen_group_adds").delete().eq("group_id", group);
    check("Nobody else can clear it", only(await stored(group), friend));
    const { error } = await sam.client.from("unseen_group_adds").insert({ group_id: group, user_id: sam.id });
    const { error: changed } = await friend.client.from("unseen_group_adds").update({ user_id: sam.id }).eq("group_id", group);
    check("Nobody can add or change one directly", Boolean(error) && Boolean(changed) && only(await stored(group), friend), `${why(error)}; ${why(changed)}`);
  }
  {
    const { error } = await friend.client.from("unseen_group_adds").delete().eq("group_id", group).eq("user_id", friend.id);
    check("Opening the group clears your own", !error && (await stored(group)).length === 0, why(error));
  }

  // --- Coming back ----------------------------------------------------------------------------
  {
    await friend.client.rpc("leave_group", { p_group_id: group });
    const left = !(await isMember(group, friend.id));
    const { ids } = await add(sam.client, group, [friend]);
    check("Someone who left can be added again, and it's new to them again", left && only(ids, friend) && only(await stored(group), friend));
    await sam.client.rpc("remove_group_member", { p_group_id: group, p_member_id: friend.id });
    check("Being removed clears it", (await stored(group)).length === 0);
    const again = await add(sam.client, group, [friend]);
    check("Someone who was removed can be added again", only(again.ids, friend), why(again.error));
    await friend.client.rpc("leave_group", { p_group_id: group });
  }

  // --- The setting ----------------------------------------------------------------------------
  {
    const { error: saving } = await friend.client.rpc("set_my_preference", { key: SETTING, value: false });
    const seen = await list(sam.client, group);
    const { error, ids } = await add(sam.client, group, [friend]);
    check("Someone who's turned off being added is still in the list, but can't be added", !saving && !error && seen.find(friend)?.can_add === false && ids.length === 0 && !(await isMember(group, friend.id)), `${why(saving)}; ${why(error)}`);
    const { data: joined } = await joinGroup(friend, (await groupRow(group)).invite_code);
    check("...though they can still join with the code, and that isn't marked new", joined?.[0]?.status === "joined" && (await stored(group)).length === 0, joined?.[0]?.status);
    await friend.client.rpc("leave_group", { p_group_id: group });
    await friend.client.rpc("set_my_preference", { key: SETTING, value: true });
    const back = await add(sam.client, group, [friend]);
    check("...and once it's on again, they can be added", only(back.ids, friend), why(back.error));
  }
  {
    const { error } = await sam.client.rpc("friends_can_add_to_groups", { person: friend.id });
    check("The setting can't be asked about directly", Boolean(error), why(error));
  }

  // --- The edges ------------------------------------------------------------------------------
  {
    const many = (count) => Array.from({ length: count }, () => randomUUID());
    const [most, tooMany, none] = [await add(sam.client, group, many(200)), await add(sam.client, group, many(201)), await add(sam.client, group, [])];
    check("200 can be asked for at once, and more are refused (22023)", !most.error && tooMany.error?.code === "22023" && !none.error && none.ids.length === 0, [most, tooMany, none].map(({ error }) => why(error)).join("; "));
  }
  {
    const second = await newGroup("Add 2");
    await add(sam.client, second, [friend]);
    await sam.client.rpc("leave_group", { p_group_id: second });
    check("If the creator leaves, someone who was added takes over", (await groupRow(second))?.created_by === friend.id);
    const { error } = await add(sam.client, second, [friend]);
    check("...and the one who left can't add anyone", error?.code === "42501", why(error));
    await friend.client.rpc("leave_group", { p_group_id: second });
    check("When the last one leaves, the group still goes", (await groupRow(second)) === null);
  }
  {
    const { error } = await friend.client.rpc("set_notification_setting", { p_kind: "group_add", p_on: false });
    const row = async () => (await admin.from("notification_settings").select("*").eq("user_id", friend.id).maybeSingle()).data;
    const off = await row();
    await friend.client.rpc("set_notification_setting", { p_kind: "group_add", p_on: true });
    const on = await row();
    check("The notification has its own switch, which leaves the others alone", !error && off?.group_add === false && on?.group_add === true && isDeepStrictEqual({ ...off, group_add: true, updated_at: null }, { ...on, updated_at: null }), why(error));
  }
}

// A pick's stored song details (picks.music): what the column accepts, and
// that it follows the picks rules (the owner reads it at once, friends and
// group-mates only after the reveal, strangers never). It reuses run()'s A
// (the owner), B (A's friend) and S (a stranger to A), to keep logins down.
async function songDetails(owner, friend, stranger) {
  console.log("\nA pick's stored song details (picks.music)");
  const mate = await createTestPerson("MusicMate");
  const { data: groupId } = await owner.client.rpc("create_group", { p_name: `${TEST_GROUP_PREFIX} ${runId} Music` });
  await joinGroup(mate, (await groupRow(groupId)).invite_code);
  // The group is the only link between them (friendsOf leaves out the app
  // owner, whom everyone may be friends with while the owner switch is on).
  check(
    "The music group-mate is in the group but isn't the pick owner's friend",
    (await isMember(groupId, mate.id)) && !(await areFriends(owner.id, mate.id)),
  );

  const music = {
    v: 1,
    spotifyId: "TestTrack0000000000001",
    title: "Test song",
    artists: ["Test artist"],
    album: "Test album",
    durationMs: 200000,
    isrc: null,
    cover: { large: "https://i.scdn.co/image/test", small: "https://i.scdn.co/image/test" },
    links: { spotify: "https://open.spotify.com/track/TestTrack0000000000001", appleMusic: null, deezer: null },
    previews: { itunes: null, deezerId: "3135556" },
  };

  // The owner's pick for the upcoming reveal (saved without music first, so
  // it exists whatever happens to the column), and one already revealed.
  const { data: upcoming, error: upcomingError } = await owner.client
    .from("picks")
    .insert(testPick(new Date(serverNow() + 6 * DAY)))
    .select("id")
    .single();
  if (upcomingError) throw new Error(`Couldn't add the owner's upcoming pick: ${upcomingError.message}`);
  const { data: revealed, error: revealedError } = await admin
    .from("picks")
    .insert({ ...testPick(new Date(serverNow() - DAY)), user_id: owner.id })
    .select("id")
    .single();
  if (revealedError) throw new Error(`Couldn't add the owner's revealed pick: ${revealedError.message}`);

  const setMusic = async (client, pickId, value) =>
    (await client.from("picks").update({ music: value }).eq("id", pickId).select("id")).error;

  {
    const error = await setMusic(owner.client, upcoming.id, music);
    check("The owner can save song details on their pick", !error, error?.message);
  }
  {
    const { error } = await admin.from("picks").update({ music }).eq("id", revealed.id);
    check("Song details can be stored on a revealed pick (by the server)", !error, error?.message);
  }
  {
    const error = await setMusic(owner.client, upcoming.id, null);
    const row = await actualPick(upcoming.id);
    check("No song details (null) is accepted", !error && row?.music === null, error?.message);
  }
  for (const [label, value] of [
    ["an array", [music]],
    ["a string", "Test song"],
    ["a number", 1],
    ["an object without v", { title: "Test song", artists: ["Test artist"] }],
    ["an object over 8 KB", { ...music, padding: "x".repeat(9000) }],
  ]) {
    const error = await setMusic(owner.client, upcoming.id, value);
    check(`Song details that are ${label} are refused`, error?.code === "23514", error?.code ?? error?.message ?? "it was saved");
  }
  {
    const error = await setMusic(owner.client, upcoming.id, { ...music, padding: "x".repeat(4000) });
    check("Song details of a few KB are fine", !error, error?.message);
  }
  {
    const error = await setMusic(owner.client, upcoming.id, music);
    check("...and so are ordinary ones", !error, error?.message);
  }

  // What each person reads of the music column: the value, or null if they
  // can't read the row (or the column).
  const musicSeenBy = async (client, pickId) => {
    const { data, error } = await client.from("picks").select("music").eq("id", pickId);
    return !error && data?.length === 1 ? data[0].music : null;
  };
  check(
    "The owner reads their own song details before the reveal",
    isDeepStrictEqual(await musicSeenBy(owner.client, upcoming.id), music),
  );
  check("A friend can't read them before the reveal", (await musicSeenBy(friend.client, upcoming.id)) === null);
  check("A group-mate can't read them before the reveal", (await musicSeenBy(mate.client, upcoming.id)) === null);
  check("A stranger can't read them before the reveal", (await musicSeenBy(stranger.client, upcoming.id)) === null);
  check("Logged-out visitors can't read them", (await musicSeenBy(loggedOut, upcoming.id)) === null);
  check(
    "A friend reads them once the reveal has passed",
    isDeepStrictEqual(await musicSeenBy(friend.client, revealed.id), music),
  );
  check(
    "A group-mate reads them once the reveal has passed",
    isDeepStrictEqual(await musicSeenBy(mate.client, revealed.id), music),
  );
  check("A stranger still can't read them after the reveal", (await musicSeenBy(stranger.client, revealed.id)) === null);
  {
    const error = await setMusic(friend.client, upcoming.id, { ...music, title: "Hacked" });
    check("Nobody else can change them", (await actualPick(upcoming.id))?.music?.title === "Test song", error?.message);
  }
}

// The heart of it: one person ("Sam") with picks, a photo and a comment, and
// eight people who are connected to them in different ways (or not at all).
async function whoCanSeeWhat() {
  console.log("\nWho can see what");
  const sam = await createTestPerson("Sam");
  const friend = await createTestPerson("Friend");
  const groupMate = await createTestPerson("GroupMate");
  const stranger = await createTestPerson("Stranger");
  const friendOfFriend = await createTestPerson("FriendOfFriend");
  const otherGroup = await createTestPerson("OtherGroup");
  const exFriend = await createTestPerson("ExFriend");
  const exGroupMate = await createTestPerson("ExGroupMate");

  // Sam's things: this week's revealed pick, an older one, next week's
  // (not revealed yet), a photo, and a comment.
  const { data: picks, error: picksError } = await admin
    .from("picks")
    .insert([
      { ...testPick(new Date(serverNow() - DAY)), user_id: sam.id },
      { ...testPick(new Date(serverNow() - 8 * DAY)), user_id: sam.id },
    ])
    .select("id, reveal_at");
  if (picksError) throw new Error(`Couldn't add Sam's picks: ${picksError.message}`);
  const [thisWeek, older] = picks.sort((x, y) => Date.parse(y.reveal_at) - Date.parse(x.reveal_at));
  const { data: upcoming } = await sam.client
    .from("picks")
    .insert(testPick(new Date(serverNow() + 6 * DAY)))
    .select("id")
    .single();
  const photoPath = `${sam.id}/${randomUUID()}.jpg`;
  await photos(sam.client).upload(photoPath, tinyPhoto(), { contentType: "image/jpeg" });
  await sam.client.from("profiles").update({ avatar_url: photoPath }).eq("id", sam.id);
  const { data: comment } = await sam.client
    .from("comments")
    .insert({ pick_id: thisWeek.id, body: "My song this week" })
    .select("id")
    .single();
  if (!upcoming || !comment) throw new Error("Couldn't set up Sam's things.");

  // The connections.
  await addFriend(friend, sam.code);
  const { data: samsGroup } = await sam.client.rpc("create_group", { p_name: `${TEST_GROUP_PREFIX} ${runId} Sam` });
  const samsGroupCode = (await groupRow(samsGroup)).invite_code;
  await joinGroup(groupMate, samsGroupCode);
  await addFriend(friendOfFriend, friend.code);
  const { data: otherGroupId } = await groupMate.client.rpc("create_group", {
    p_name: `${TEST_GROUP_PREFIX} ${runId} Other`,
  });
  await joinGroup(otherGroup, (await groupRow(otherGroupId)).invite_code);
  // Everyone connected to Sam likes Sam's song this week, including the two
  // who disconnect afterwards (they like it first).
  const like = async (person) =>
    (await person.client.from("likes").insert({ pick_id: thisWeek.id, user_id: person.id })).error;
  const likeErrors = [await like(friend), await like(groupMate)];
  await addFriend(exFriend, sam.code);
  likeErrors.push(await like(exFriend));
  const { error: unfriendError } = await exFriend.client.rpc("remove_friend", { p_friend_id: sam.id });
  await joinGroup(exGroupMate, samsGroupCode);
  likeErrors.push(await like(exGroupMate));
  const { error: leaveError } = await exGroupMate.client.rpc("leave_group", { p_group_id: samsGroup });
  check("Unfriending ends the friendship on both sides", !unfriendError && !(await areFriends(sam.id, exFriend.id)));
  check("Leaving a group takes you out of it", !leaveError && !(await isMember(samsGroup, exGroupMate.id)));

  const columns = ["Profile", "Photo", "This week's song", "Older songs", "Next week's song", "Comments"];
  const everything = [true, true, true, true, true, true];
  const revealedOnly = [true, true, true, true, false, true];
  // Since Stage 5, anyone signed in can see someone's current profile photo
  // (search results and friend requests show it), but nothing else.
  const photoOnly = [false, true, false, false, false, false];
  const viewers = [
    ["Sam themself", sam, everything],
    ["Sam's friend", friend, revealedOnly],
    ["Someone in a group with Sam", groupMate, revealedOnly],
    ["A stranger", stranger, photoOnly],
    ["A friend of Sam's friend", friendOfFriend, photoOnly],
    ["Someone in another group with Sam's group-mate", otherGroup, photoOnly],
    ["Someone who unfriended Sam", exFriend, photoOnly],
    ["Someone who left Sam's group", exGroupMate, photoOnly],
  ];

  const table = [];
  for (const [label, viewer, expected] of viewers) {
    const actual = [
      await canSeeProfile(viewer.client, sam.id),
      await canSeePhoto(viewer.client, photoPath),
      await canSee(viewer.client, thisWeek.id),
      await canSee(viewer.client, older.id),
      await canSee(viewer.client, upcoming.id),
      await canSeeComment(viewer.client, comment.id),
    ];
    const wrong = columns.filter((_, index) => actual[index] !== expected[index]);
    check(`${label}: sees exactly what they should`, wrong.length === 0, wrong.length ? `wrong: ${wrong.join(", ")}` : "");
    table.push([label, actual]);
  }
  check(
    "It works both ways: Sam sees their friend and group-mate, not the others",
    (await canSeeProfile(sam.client, friend.id)) &&
      (await canSeeProfile(sam.client, groupMate.id)) &&
      !(await canSeeProfile(sam.client, stranger.id)) &&
      !(await canSeeProfile(sam.client, friendOfFriend.id)) &&
      !(await canSeeProfile(sam.client, otherGroup.id)),
  );

  const likesSeen = async (viewer) => {
    const { data } = await viewer.client.from("likes").select("user_id").eq("pick_id", thisWeek.id);
    return (data ?? []).map((row) => row.user_id).sort();
  };
  check("Friends and group-mates can like Sam's song", likeErrors.every((error) => !error), likeErrors.find(Boolean)?.message);
  check(
    "Sam sees every like on their song, even from people who've since unfriended them or left the group",
    JSON.stringify(await likesSeen(sam)) === JSON.stringify([friend.id, groupMate.id, exFriend.id, exGroupMate.id].sort()),
  );
  check(
    "...and so do Sam's friend and group-mate, though they aren't connected to each other or to those who left",
    JSON.stringify(await likesSeen(friend)) === JSON.stringify([friend.id, groupMate.id, exFriend.id, exGroupMate.id].sort()) &&
      JSON.stringify(await likesSeen(groupMate)) === JSON.stringify([friend.id, groupMate.id, exFriend.id, exGroupMate.id].sort()),
  );
  {
    const seen = await Promise.all([stranger, friendOfFriend, otherGroup, exFriend, exGroupMate].map(likesSeen));
    check("Nobody else sees any likes on it (not even the two who disconnected)", seen.every((ids) => ids.length === 0));
  }

  // A table to show Lewis.
  const firstWidth = Math.max(...table.map(([label]) => label.length)) + 2;
  console.log("\n  What each person could see of Sam's things (yes = could see it):\n");
  console.log(`  ${"".padEnd(firstWidth)}${columns.map((column) => column.padEnd(column.length + 2)).join("")}`);
  for (const [label, actual] of table) {
    console.log(
      `  ${label.padEnd(firstWidth)}${actual
        .map((seen, index) => (seen ? "yes" : "no").padEnd(columns[index].length + 2))
        .join("")}`,
    );
  }
  return { sam, friend, groupMate, stranger, friendOfFriend };
}

// Everyone who can see a post (a revealed pick or a Midweek Mix answer) sees
// every like, comment, reply and GIF comment on it, whoever wrote it, and can
// reply to any of them; nobody else sees or adds anything. And the three
// functions around it: people_cards() (names, photos and your link to them),
// mutual_friends() and can_see_posts_of() (the server's key only).
//
// It reuses whoCanSeeWhat()'s Sam (whose posts they are), Sam's friend, Sam's
// group-mate (not connected to the friend), a friend of Sam's friend and a
// stranger. The rest never log in: someone who has unfriended Sam, two more
// friends of Sam's friend's friend and someone who goes back to unconfirmed. Those,
// and Sam's picks here, are removed at the end, for the checks after these.
async function openReactions(seeing) {
  console.log("\nEveryone who sees a post sees its likes and comments");
  const made = { picks: [], people: [] };
  const sections = [
    ["likes and comments", openReactionsChecks],
    ["names, photos and mutual friends", peopleCardsChecks],
  ];
  for (const [what, checks] of sections) {
    try {
      await checks(seeing, made);
    } catch (error) {
      check(`The open ${what} checks ran to the end`, false, error.message);
    }
  }
  if (made.picks.length > 0) await admin.from("picks").delete().in("id", made.picks);
  await admin.from("friend_requests").delete().eq("from_id", seeing.sam.id).eq("to_id", seeing.stranger.id);
  for (const person of made.people) await deletePerson(person);
}

const befriendAsServer = async (one, other) => {
  const { error } = await admin.from("friendships").insert([
    { user_id: one.id, friend_id: other.id },
    { user_id: other.id, friend_id: one.id },
  ]);
  if (error) throw new Error(`Couldn't make ${one.label} and ${other.label} friends: ${error.message}`);
};
const unfriendAsServer = async (one, other) => {
  await admin.from("friendships").delete().eq("user_id", one.id).eq("friend_id", other.id);
  await admin.from("friendships").delete().eq("user_id", other.id).eq("friend_id", one.id);
};

async function openReactionsChecks({ sam, friend, groupMate: mate, stranger, friendOfFriend }, made) {
  const iso = (time) => new Date(time).toISOString();
  const same = (one, other) => isDeepStrictEqual([...one].sort(), [...other].sort());
  const past = await createTestPerson("OpenPast", { logIn: false });
  made.people.push(past); // liked and commented, then unfriended Sam
  const viewers = [
    ["the owner", sam.client],
    ["a friend", friend.client],
    ["a group-mate", mate.client],
  ];
  const outsiders = [
    ["a friend's friend", friendOfFriend.client],
    ["a stranger", stranger.client],
    ["a logged-out visitor", loggedOut],
  ];

  const addPick = async (time) => {
    const { data, error } = await admin.from("picks").insert({ ...testPick(new Date(time)), user_id: sam.id }).select("id").single();
    if (error) throw new Error(`Couldn't add a pick: ${error.message}`);
    made.picks.push(data.id);
    return data.id;
  };
  const places = [
    {
      what: "a revealed pick",
      likes: "likes",
      comments: "comments",
      column: "pick_id",
      id: await addPick(serverNow() - 36 * DAY),
      hidden: { what: "a pick that isn't revealed", id: await addPick(serverNow() + 20 * DAY) },
    },
  ];
  if (!IS_LIVE) {
    const shown = await gifTestPrompt("OpenReactions", 2008);
    const later = await gifTestPrompt("OpenReactionsLater", 2008);
    const place = { what: "a Midweek Mix answer", likes: "mix_likes", comments: "mix_comments", column: "answer_id", id: await shown.answer(sam, { asServer: true }) };
    places.push({ ...place, hidden: { what: "an answer to a prompt that hasn't opened", id: await later.answer(sam, { asServer: true }), prompt: later.prompt.id } });
  }

  for (const { what, likes, comments, column, id, hidden } of places) {
    // What was there before, written with the server's key and dated weeks ago:
    // a like from each, and a comment from each, one of them a GIF, with a
    // reply to the friend's from the group-mate.
    const fill = async (on) => {
      const then = (minutes) => iso(serverNow() - 20 * DAY + minutes * 60_000);
      const liked = await admin.from(likes).insert([friend, mate, past].map((one, index) => ({ [column]: on, user_id: one.id, created_at: then(index) })));
      const row = (one, body, minutes, extra = {}) => ({ [column]: on, user_id: one.id, body, created_at: then(minutes), ...extra });
      const said = await admin
        .from(comments)
        .insert([row(sam, "Open: Sam's", 1), row(friend, "Open: the friend's", 2), row(mate, "Open: the group-mate's", 3)])
        .select("id, user_id");
      const withGif = await admin.from(comments).insert(row(past, "", 4, gifColumns("OpenPast"))).select("id").single();
      const friends = said.data?.find((one) => one.user_id === friend.id)?.id;
      const replied = await admin.from(comments).insert(row(mate, "Open: a reply", 5, { parent_id: friends })).select("id").single();
      const problem = liked.error ?? said.error ?? withGif.error ?? replied.error;
      if (problem) throw new Error(`Couldn't add likes and comments to ${what}: ${problem.message}`);
      return { all: [...said.data.map((one) => one.id), withGif.data.id, replied.data.id], friends, mates: said.data.find((one) => one.user_id === mate.id).id, pasts: withGif.data.id };
    };
    const likersSeen = async (client, on) => ((await client.from(likes).select("user_id").eq(column, on)).data ?? []).map((row) => row.user_id);
    const commentsSeen = async (client, on) => ((await client.from(comments).select("id").eq(column, on)).data ?? []).map((row) => row.id);

    const there = await fill(id);
    for (const [who, client] of viewers) {
      const seen = { likers: await likersSeen(client, id), comments: await commentsSeen(client, id) };
      check(
        `On ${what}, ${who} sees every like from before, one from someone who has since unfriended its owner included`,
        same(seen.likers, [friend.id, mate.id, past.id]),
        `${seen.likers.length} of 3`,
      );
      check(`...and every comment, reply and GIF comment (${who})`, same(seen.comments, there.all), `${seen.comments.length} of ${there.all.length}`);
    }
    {
      const seen = [];
      for (const [who, client] of outsiders) {
        if ((await likersSeen(client, id)).length > 0 || (await commentsSeen(client, id)).length > 0) seen.push(who);
      }
      check(`A friend's friend, a stranger and a logged-out visitor see none of it on ${what}`, seen.length === 0, seen.join(", "));
    }

    // Replying to anyone's comment.
    const reply = async (client, body, parent_id) => {
      const { error } = await client.from(comments).insert({ [column]: id, body, parent_id });
      const { data } = await admin.from(comments).select("id, user_id, parent_id").eq(column, id).eq("body", body).maybeSingle();
      return { error, row: data };
    };
    for (const [who, person, parent, whose] of [
      ["A friend", friend, there.mates, "the group-mate's comment"],
      ["A friend", friend, there.pasts, "the GIF comment of someone who has unfriended the owner"],
      ["A group-mate", mate, there.friends, "the friend's comment"],
      ["A group-mate", mate, there.pasts, "the GIF comment of someone who has unfriended the owner"],
    ]) {
      const { error, row } = await reply(person.client, `Open: ${who} to ${whose}`, parent);
      check(`${who} can reply to ${whose} on ${what}, as themselves`, !error && row?.user_id === person.id && row?.parent_id === parent, replyWhy(error));
    }
    {
      const got = [];
      for (const [who, client] of outsiders) {
        const answer = await reply(client, `Open: ${who}`, there.friends);
        if (!replyRefused(answer.error) || answer.row) got.push(`${who} replied`);
      }
      for (const [who, person] of [["a friend's friend", friendOfFriend], ["a stranger", stranger]]) {
        const { error } = await person.client.from(likes).insert({ [column]: id, user_id: person.id });
        if (!replyRefused(error)) got.push(`${who} liked it`);
      }
      check(`A friend's friend, a stranger and a logged-out visitor can't reply to or like ${what}`, got.length === 0, got.join("; "));
    }
    {
      // Seeing someone's like or comment never lets you remove it.
      await friend.client.from(likes).delete().eq(column, id).eq("user_id", mate.id);
      await friend.client.from(comments).delete().eq("id", there.mates);
      const { data: like } = await admin.from(likes).select("user_id").eq(column, id).eq("user_id", mate.id);
      const { data: comment } = await admin.from(comments).select("id").eq("id", there.mates);
      check(
        `A friend who sees the group-mate's like and comment on ${what} still can't remove them`,
        (await likersSeen(friend.client, id)).includes(mate.id) && (await commentsSeen(friend.client, id)).includes(there.mates) && like?.length === 1 && comment?.length === 1,
      );
    }

    // The same numbers for everyone.
    {
      const numbers = [];
      for (const [, client] of viewers) numbers.push(`${(await likersSeen(client, id)).length} likes, ${(await commentsSeen(client, id)).length} comments`);
      const { count } = await admin.from(comments).select("id", { count: "exact", head: true }).eq(column, id);
      check(`The owner, a friend and a group-mate count the same likes and comments on ${what}`, numbers.every((one) => one === `3 likes, ${count} comments`), numbers.join("; "));
      if (likes === "likes") {
        const counted = [];
        for (const [, client] of viewers) {
          const { data } = await client.rpc("post_counts", { pick_ids: [id] });
          counted.push(`${data?.[0]?.likes} likes, ${data?.[0]?.comments} comments`);
        }
        check("...and the profile grid's numbers are the same ones", isDeepStrictEqual(counted, numbers), counted.join("; "));
      }
    }

    await commentLikesChecks({ what, comments, column, id, there, sam, friend, mate, outsiders, strangers: [friendOfFriend, stranger] });

    // Before the reveal, or before the prompt opens.
    const early = await fill(hidden.id);
    if (hidden.prompt) {
      const { error } = await admin.from("mix_prompts").update({ opens_at: "2090-01-09T14:00:00Z", closes_at: "2090-01-12T13:59:59Z" }).eq("id", hidden.prompt);
      if (error) throw new Error(`Couldn't move a test prompt to 2090: ${error.message}`);
    }
    {
      const seen = [];
      for (const [who, client] of [...viewers.slice(1), ...outsiders]) {
        if ((await likersSeen(client, hidden.id)).length > 0 || (await commentsSeen(client, hidden.id)).length > 0) seen.push(who);
      }
      for (const [who, person] of [["a friend", friend], ["a group-mate", mate]]) {
        const { error } = await person.client.from(comments).insert({ [column]: hidden.id, body: `Open: early from ${who}`, parent_id: early.friends });
        if (!replyRefused(error)) seen.push(`${who} replied`);
        const liked = await person.client.from(COMMENT_LIKES[comments].table).insert({ comment_id: early.friends });
        if (!replyRefused(liked.error)) seen.push(`${who} liked a comment`);
      }
      await admin.from(COMMENT_LIKES[comments].table).insert({ comment_id: early.friends, user_id: past.id });
      for (const [who, client] of [...viewers.slice(1), ...outsiders]) {
        const { data } = await client.rpc(COMMENT_LIKES[comments].counts, { comment_ids: early.all });
        if (data?.length > 0) seen.push(`${who} counted a comment's likes`);
      }
      check(`Nobody but its owner sees or adds anything on ${hidden.what}, a friend and a group-mate included`, seen.length === 0, seen.join(", "));
    }
  }
}

const COMMENT_LIKES = {
  comments: { table: "comment_likes", counts: "comment_like_counts", totals: "comment_like_totals" },
  mix_comments: { table: "mix_comment_likes", counts: "mix_comment_like_counts", totals: "mix_comment_like_totals" },
};

// Likes on the comments of a post that's showing: anyone who can see a comment
// can like it, their own included, as themselves; everyone who can see it
// gets the same number; and nobody can read who liked it.
async function commentLikesChecks({ what, comments, column, id, there, sam, friend, mate, outsiders, strangers }) {
  const { table, counts, totals } = COMMENT_LIKES[comments];
  const { data: own } = await admin.from(comments).select("id").eq(column, id).eq("user_id", sam.id).single();
  const like = async (person, comment, extra = {}) => (await person.client.from(table).insert({ comment_id: comment, ...extra })).error;
  const stored = async (comment) => ((await admin.from(table).select("user_id").eq("comment_id", comment)).data ?? []).map((row) => row.user_id);
  const counted = async (client, ids = there.all) => {
    const { data, error } = await client.rpc(counts, { comment_ids: ids });
    return { code: error?.code, rows: new Map((data ?? []).map((row) => [row.comment_id, [row.likes, row.liked_by_you, row.liked_by_author]])) };
  };

  // The friend's comment: liked by everyone who can see it. Sam's: by Sam.
  const problems = [];
  for (const [who, person, comment] of [
    ["the owner, a friend's", sam, there.friends],
    ["a friend, their own", friend, there.friends],
    ["a group-mate, a friend's", mate, there.friends],
    ["a friend, the GIF of someone who has unfriended the owner", friend, there.pasts],
    ["the owner, their own", sam, own.id],
  ]) {
    const error = await like(person, comment);
    if (error || !(await stored(comment)).includes(person.id)) problems.push(`${who}: ${error?.code ?? "not saved"}`);
  }
  check(`Everyone who sees a comment on ${what} can like it, as themselves, their own included`, problems.length === 0, problems.join("; "));

  const wanted = (you) => new Map([
    [there.friends, [3, true, true]],
    [there.pasts, [1, you === friend, false]],
    [own.id, [1, you === sam, false]],
  ]);
  for (const [who, person] of [["the owner", sam], ["a friend", friend], ["a group-mate", mate]]) {
    const { rows } = await counted(person.client);
    check(
      `On ${what}, ${who} gets everyone's number of likes, whether they're one, and "by author" (never for the owner's own comment)`,
      rows.size === 3 && [...wanted(person)].every(([comment, row]) => isDeepStrictEqual(rows.get(comment), row)),
      JSON.stringify([...rows.values()]),
    );
  }

  const twice = await like(friend, there.friends);
  const asAnother = await like(friend, there.mates, { user_id: mate.id });
  const dated = await like(friend, there.mates, { created_at: new Date(0).toISOString() });
  check(
    `A comment on ${what} can't be liked twice, as someone else, or with a made-up time`,
    twice?.code === "23505" && asAnother?.code === "42501" && dated?.code === "42501" && (await stored(there.mates)).length === 0,
    [twice, asAnother, dated].map((error) => error?.code ?? "saved").join(", "),
  );
  {
    const seen = [];
    for (const person of [sam, friend, mate]) {
      const { data } = await person.client.from(table).select("user_id").in("comment_id", there.all);
      if (!data?.length || data.some((row) => row.user_id !== person.id)) seen.push(person.label);
    }
    check(`...and nobody can read who else liked one, the post's owner included`, seen.length === 0, seen.join(", "));
    const direct = await friend.client.rpc(totals, { p_comment_id: there.friends });
    check("...or count one without the check that they can see it", Boolean(direct.error), "it answered");
  }
  {
    const got = [];
    for (const [who, client] of outsiders) {
      const { error } = await client.from(table).insert({ comment_id: there.friends });
      if (!error) got.push(`${who} liked it`);
      const { code, rows } = await counted(client);
      if (rows.size > 0) got.push(`${who} counted`);
      if (client === loggedOut && code !== "42501") got.push(`${who} could ask`);
    }
    for (const person of strangers) if ((await stored(there.friends)).includes(person.id)) got.push(`${person.label} is stored`);
    check(`A friend's friend, a stranger and a logged-out visitor can't like or count anything on ${what}`, got.length === 0, got.join("; "));
  }
  {
    await sam.client.from(table).delete().eq("comment_id", there.friends).eq("user_id", friend.id);
    const { error } = await friend.client.from(table).update({ comment_id: there.mates }).eq("comment_id", there.friends);
    const kept = (await stored(there.friends)).length === 3;
    await friend.client.from(table).delete().eq("comment_id", there.friends).eq("user_id", friend.id);
    const left = await stored(there.friends);
    check("You can remove your own like, never someone else's, and never move one", kept && Boolean(error) && left.length === 2 && !left.includes(friend.id), `${left.length} left`);
  }
  {
    const { code } = await counted(friend.client, Array.from({ length: 201 }, () => randomUUID()));
    check("At most 200 comments can be counted at a time", code === "22023", code ?? "it answered");
    // The app asks for a comment's author this way: a second link from comments
    // to profiles would make it refuse.
    const { data, error } = await friend.client.from(comments).select("id, author:profiles(display_name)").eq("id", there.friends).maybeSingle();
    check("A comment's author still loads without saying which link to use", !error && Boolean(data?.author), error?.code);
  }
  {
    const { data: gone } = await admin.from(comments).insert({ [column]: id, user_id: friend.id, body: "Open: deleted" }).select("id").single();
    await like(friend, gone.id);
    const before = await stored(gone.id);
    await admin.from(comments).delete().eq("id", gone.id);
    check("Deleting a comment deletes its likes", before.length === 1 && (await stored(gone.id)).length === 0);
  }
}

async function peopleCardsChecks({ sam, friend, groupMate: mate, stranger, friendOfFriend }, made) {
  const label = (person) => `Test ${person.label} ${runId}`;
  const code = (error) => error?.code ?? "it answered";
  // Both friends of Sam's friend's friend, and only the first is Sam's too.
  const mutual = await createTestPerson("AMutual", { logIn: false });
  const notMutual = await createTestPerson("BNotMutual", { logIn: false });
  // Shares Sam's friend with Sam, then goes back to unconfirmed (only confirmed accounts can make friends).
  const unconfirmed = await createTestPerson("OpenUnconfirmed", { logIn: false });
  made.people.push(mutual, notMutual, unconfirmed);
  await befriendAsServer(mutual, sam);
  await befriendAsServer(mutual, friendOfFriend);
  await befriendAsServer(notMutual, friendOfFriend);
  await befriendAsServer(unconfirmed, friend);
  const { error: notUnconfirmed } = await admin.from("profiles").update({ name_confirmed: false }).eq("id", unconfirmed.id);
  if (notUnconfirmed) throw new Error(`Couldn't unconfirm an account: ${notUnconfirmed.message}`);

  // --- people_cards() -------------------------------------------------------------------------------
  const cards = async (client, people) => {
    const { data, error } = await client.rpc("people_cards", { person_ids: people });
    return { rows: data ?? [], error, of: (person) => data?.find((row) => row.person_id === person.id) };
  };
  const { data: profile } = await admin.from("profiles").select("avatar_url").eq("id", sam.id).single();
  for (const [who, person, relation] of [
    ["A friend", friend, "friend"],
    ["A group-mate", mate, "none"],
    ["A friend's friend", friendOfFriend, "none"],
    ["A stranger", stranger, "none"],
  ]) {
    const { rows, error } = await cards(person.client, [sam.id]);
    check(
      `${who} can look up Sam's name, current photo and their own link to them ("${relation}"), and nothing else`,
      !error && Boolean(profile?.avatar_url) && isDeepStrictEqual(rows, [{ person_id: sam.id, person_name: label(sam), person_photo: profile.avatar_url, relation }]),
      error ? code(error) : JSON.stringify(rows),
    );
  }
  {
    const { rows, error, of } = await cards(friend.client, [sam.id, mate.id, stranger.id, unconfirmed.id, randomUUID()]);
    check(
      "Several can be looked up at once; an unconfirmed account and an unknown ID are left out",
      !error && rows.length === 3 && of(sam)?.relation === "friend" && of(mate)?.person_name === label(mate) && of(stranger)?.person_name === label(stranger),
      error ? code(error) : JSON.stringify(rows.map((row) => row.person_name)),
    );
  }
  {
    const { error: asked } = await sam.client.rpc("send_friend_request", { p_person_id: stranger.id });
    const [sent, received] = [(await cards(sam.client, [stranger.id])).of(stranger), (await cards(stranger.client, [sam.id])).of(sam)];
    check("A friend request shows as “sent” to who sent it and “received” to who got it", !asked && sent?.relation === "sent" && received?.relation === "received", `${sent?.relation}, ${received?.relation}`);
    const other = (await cards(friend.client, [stranger.id])).of(stranger);
    check("...and nobody else learns of it", other?.relation === "none" && !JSON.stringify(other).includes(sam.id), JSON.stringify(other));
  }
  {
    const { data, error } = await stranger.client.from("profiles").select("id, created_at").eq("id", sam.id);
    check(
      "A stranger who can look up Sam's name still can't read their profile, when they joined included",
      (await cards(stranger.client, [sam.id])).rows.length === 1 && !error && data.length === 0,
      JSON.stringify(data),
    );
  }
  {
    const others = (count) => Array.from({ length: count }, () => randomUUID());
    const most = await cards(friend.client, [...others(199), sam.id]);
    const over = await cards(friend.client, [...others(200), sam.id]);
    check("200 people can be looked up at once", !most.error && most.rows.length === 1, code(most.error));
    check("...and more than 200 are refused (22023)", over.error?.code === "22023", code(over.error));
  }
  {
    const { error } = await cards(loggedOut, [sam.id]);
    check("Logged-out visitors can't look anyone up (42501)", error?.code === "42501", code(error));
  }

  // --- mutual_friends() -----------------------------------------------------------------------------
  // (The owner account is everyone's friend while its switch is on.)
  const mutuals = async (client, personId) => {
    const { data, error } = await client.rpc("mutual_friends", { p_person_id: personId });
    return { error, rows: data?.filter((row) => row.person_id !== ownerId) ?? null };
  };
  // For these two, Sam's group-mate is also friends with the friend's friend. They
  // only share a group with Sam, so they aren't a mutual friend and aren't named.
  await befriendAsServer(mate, friendOfFriend);
  for (const [who, person, other] of [
    ["Sam, about their friend's friend,", sam, friendOfFriend],
    ["the friend's friend, about Sam,", friendOfFriend, sam],
  ]) {
    const { rows, error } = await mutuals(person.client, other.id);
    check(
      `Mutual friends gives ${who} the two they share, by name, with their photos and nothing else`,
      !error &&
        isDeepStrictEqual(rows, [
          { person_id: mutual.id, person_name: label(mutual), person_photo: null },
          { person_id: friend.id, person_name: label(friend), person_photo: null },
        ]),
      error ? code(error) : JSON.stringify(rows),
    );
  }
  await unfriendAsServer(mate, friendOfFriend);
  {
    const { rows, error } = await mutuals(stranger.client, sam.id);
    const ofMate = await mutuals(stranger.client, friendOfFriend.id);
    check("A stranger with none in common is named nobody, so never someone else's friends", !error && rows?.length === 0 && ofMate.rows?.length === 0, error ? code(error) : JSON.stringify(rows));
  }
  {
    const own = await mutuals(sam.client, sam.id);
    check("It's empty about yourself", !own.error && own.rows?.length === 0, own.error ? code(own.error) : JSON.stringify(own.rows));
    const { rows, error } = await mutuals(sam.client, unconfirmed.id);
    check("...and about an unconfirmed account", !error && rows?.length === 0, error ? code(error) : JSON.stringify(rows));
  }
  {
    const { error } = await mutuals(loggedOut, friendOfFriend.id);
    check("Logged-out visitors can't ask for mutual friends (42501)", error?.code === "42501", code(error));
  }

  // --- can_see_posts_of() ---------------------------------------------------------------------------
  const canSeePosts = async (client, viewer, owner) => {
    const { data, error } = await client.rpc("can_see_posts_of", { p_viewer: viewer.id, p_owner: owner.id });
    return error ? error.code : data;
  };
  {
    const answers = {};
    for (const [who, viewer, owner] of [
      ["themself", sam, sam],
      ["friend", friend, sam],
      ["friend, the other way", sam, friend],
      ["group-mate", mate, sam],
      ["group-mate, the other way", sam, mate],
      ["friend's friend", friendOfFriend, sam],
      ["two people Sam knows", friend, mate],
      ["stranger", stranger, sam],
    ]) {
      answers[who] = await canSeePosts(admin, viewer, owner);
    }
    check(
      "The server can ask whose posts someone sees: their own, a friend's and a group-mate's, and nobody else's",
      isDeepStrictEqual(answers, {
        themself: true,
        friend: true,
        "friend, the other way": true,
        "group-mate": true,
        "group-mate, the other way": true,
        "friend's friend": false,
        "two people Sam knows": false,
        stranger: false,
      }),
      JSON.stringify(answers),
    );
    const before = await canSeePosts(admin, mutual, sam);
    await unfriendAsServer(mutual, sam);
    check("...and it changes as soon as they disconnect", before === true && (await canSeePosts(admin, mutual, sam)) === false, String(before));
  }
  {
    const answered = [];
    for (const [who, client] of [["a friend", friend.client], ["the owner", sam.client], ["a stranger", stranger.client], ["a logged-out visitor", loggedOut]]) {
      const { error } = await client.rpc("can_see_posts_of", { p_viewer: friend.id, p_owner: sam.id });
      if (!replyRefused(error)) answered.push(`${who}: ${code(error)}`);
    }
    check("Nobody else can ask that, logged in or out", answered.length === 0, answered.join("; "));
  }
}

// Midweek Mix (mix_prompts, mix_answers, mix_comments, mix_views and
// mix_answerers): one prompt a week for everyone, answered with one song. Once
// a prompt has opened you see your people's answers to it, and can comment on
// them, whether or not you've answered it yourself ("see before you answer").
//
// It reuses whoCanSeeWhat()'s Sam, Sam's friend, Sam's group-mate (not
// connected to the friend) and a stranger to Sam, plus one new account (a
// friend who disconnects, connects again and is then deleted), to keep logins
// down.
//
// Everyone signed in can read a prompt once it opens, and the test project is
// shared, so these prompts must never be anyone's current mix: they're filed
// under free Tuesdays from 1996 to 2015 and opened then, and only their
// closes_at moves, to open or close them. The one that hasn't opened yet opens
// in 2090. They're removed at the end (cleanUp), after the accounts.
async function midweekMix({ sam, friend, groupMate: mate, stranger }) {
  console.log("\nMidweek Mix");
  const WEEK = 7 * DAY;
  const MINUTE = 60 * 1000;
  const PROMPT_COLUMNS = "id, opens_on, prompt, opens_at, closes_at";
  const text = (label) => `${TEST_PROMPT_PREFIX} ${runId} ${label}`;
  const iso = (time) => new Date(time).toISOString();
  const tomorrow = () => iso(serverNow() + DAY);
  const aMinuteAgo = () => iso(serverNow() - MINUTE);
  const sameJson = (one, other) => JSON.stringify(one) === JSON.stringify(other);

  // Turned away by the rules, rather than because the table, column or
  // function doesn't exist.
  const NOT_THERE = ["PGRST202", "PGRST204", "PGRST205", "42P01", "42703", "42883"];
  const refused = (error) => Boolean(error) && !NOT_THERE.includes(error.code);
  const why = (error) => (error ? `${error.code}: ${error.message}` : "no error");

  // Free Tuesdays, in order, from a random one on (so two runs at once are
  // unlikely to want the same ones).
  const { data: usedDates } = await admin.from("mix_prompts").select("opens_on");
  const used = new Set((usedDates ?? []).map((row) => row.opens_on));
  const freeTuesdays = Array.from({ length: 1000 }, (_, week) =>
    iso(Date.UTC(1996, 0, 2) + week * WEEK).slice(0, 10),
  ).filter((date) => !used.has(date));
  freeTuesdays.splice(0, randomBytes(2).readUInt16BE() % (freeTuesdays.length - 40));
  const nextTuesday = () => freeTuesdays.shift();
  const daysAfter = (date, days) => iso(Date.parse(`${date}T00:00:00Z`) + days * DAY).slice(0, 10);

  // Brisbane is always UTC+10: Tuesday 00:00:00 to Friday 23:59:59.
  const tuesdayMidnight = (date) => Date.parse(`${date}T00:00:00+10:00`);
  const fridayNight = (date) => Date.parse(`${daysAfter(date, 3)}T23:59:59+10:00`);
  const hasTimes = (row, opens, closes) =>
    Boolean(row) && Date.parse(row.opens_at) === opens && Date.parse(row.closes_at) === closes;

  const addPrompt = async (row) => {
    const { data, error } = await admin.from("mix_prompts").insert(row).select(PROMPT_COLUMNS).maybeSingle();
    if (data) createdPromptIds.push(data.id);
    return { row: data, id: data?.id, error };
  };
  const changePrompt = async (id, changes) =>
    (await admin.from("mix_prompts").update(changes).eq("id", id)).error;
  // What's really stored, read as the server (ignoring the rules).
  const storedPrompt = async (id) =>
    (await admin.from("mix_prompts").select(PROMPT_COLUMNS).eq("id", id).maybeSingle()).data;
  // An open prompt, opened on its own Tuesday many years ago.
  const addOpenPrompt = async (label) => {
    const date = nextTuesday();
    return addPrompt({
      opens_on: date,
      prompt: text(label),
      opens_at: iso(tuesdayMidnight(date)),
      closes_at: tomorrow(),
    });
  };

  // --- Prompts: adding them with the secret key ----------------------------------------
  const plainDate = nextTuesday();
  const plain = await addPrompt({ opens_on: plainDate, prompt: text("plain") });
  check("A prompt can be added with only its date and text", !plain.error && Boolean(plain.row), why(plain.error));
  check(
    "...and opens that Tuesday at 00:00:00 and closes that Friday at 23:59:59, Brisbane time",
    hasTimes(plain.row, tuesdayMidnight(plainDate), fridayNight(plainDate)),
    JSON.stringify(plain.row),
  );
  {
    const date = nextTuesday();
    const { row, error } = await addPrompt({ opens_on: date, prompt: text("nulls"), opens_at: null, closes_at: null });
    check(
      "Sending both times as null works them out in the same way",
      hasTimes(row, tuesdayMidnight(date), fridayNight(date)),
      error ? why(error) : JSON.stringify(row),
    );
  }
  {
    const tuesday = nextTuesday();
    const allowed = [];
    for (let day = 1; day <= 6; day += 1) {
      const { error } = await addPrompt({ opens_on: daysAfter(tuesday, day), prompt: text(`day ${day}`) });
      if (!refused(error)) allowed.push(`${day} day(s) after a Tuesday: ${why(error)}`);
    }
    check("A prompt dated any other day of the week is refused", allowed.length === 0, allowed.join("; "));
  }
  {
    const { error } = await addPrompt({ opens_on: plainDate, prompt: text("same date") });
    check("A second prompt for the same date is refused", refused(error), why(error));
  }
  {
    const date = nextTuesday();
    for (const [label, row] of [
      ["no text", { opens_on: date }],
      ["null text", { opens_on: date, prompt: null }],
      ["empty text", { opens_on: date, prompt: "" }],
      ["only spaces", { opens_on: date, prompt: "    " }],
      ["only spaces and line breaks", { opens_on: date, prompt: " \n \r\n " }],
      ["201 characters", { opens_on: date, prompt: text("long ").padEnd(201, "x") }],
    ]) {
      const { id, error } = await addPrompt(row);
      check(`A prompt with ${label} is refused`, refused(error), why(error));
      if (id) await changePrompt(id, { opens_on: nextTuesday() }); // so the next one is judged on its text
    }
    const longest = text("long ").padEnd(200, "x");
    const { row, error } = await addPrompt({ opens_on: date, prompt: longest });
    check("A prompt of exactly 200 characters is fine", !error && row?.prompt === longest, why(error));
  }
  {
    const { id } = await addPrompt({ opens_on: nextTuesday(), prompt: text("wrong date") });
    const corrected = nextTuesday();
    const error = await changePrompt(id, { opens_on: corrected });
    const row = await storedPrompt(id);
    check(
      "Correcting a prompt's date to another Tuesday works out both times again",
      !error && row?.opens_on === corrected && hasTimes(row, tuesdayMidnight(corrected), fridayNight(corrected)),
      error ? why(error) : JSON.stringify(row),
    );
    const wrongDay = await changePrompt(id, { opens_on: daysAfter(corrected, 1) });
    check(
      "...but not to a Wednesday",
      refused(wrongDay) && (await storedPrompt(id))?.opens_on === corrected,
      why(wrongDay),
    );
  }
  {
    const date = nextTuesday();
    const opens = tuesdayMidnight(date) + 5 * MINUTE;
    const closes = opens + 10 * MINUTE;
    const { row, id, error } = await addPrompt({
      opens_on: date,
      prompt: text("own times"),
      opens_at: iso(opens),
      closes_at: iso(closes),
    });
    check("The secret key can set both times itself", hasTimes(row, opens, closes), error ? why(error) : JSON.stringify(row));
    const textError = await changePrompt(id, { prompt: text("own times, reworded") });
    check(
      "...and they stay when only the text changes",
      !textError && hasTimes(await storedPrompt(id), opens, closes),
      textError ? why(textError) : JSON.stringify(await storedPrompt(id)),
    );
    const moveError = await changePrompt(id, { opens_at: iso(opens + MINUTE), closes_at: iso(closes + MINUTE) });
    check(
      "...and it can move them later on",
      !moveError && hasTimes(await storedPrompt(id), opens + MINUTE, closes + MINUTE),
      moveError ? why(moveError) : JSON.stringify(await storedPrompt(id)),
    );
    const backwards = await changePrompt(id, { closes_at: iso(opens - MINUTE) });
    check(
      "Moving the closing time to before the opening time is refused",
      refused(backwards) && hasTimes(await storedPrompt(id), opens + MINUTE, closes + MINUTE),
      why(backwards),
    );
  }
  {
    const date = nextTuesday();
    for (const [label, length] of [
      ["the same moment it opens", 0],
      ["before it opens", -MINUTE],
    ]) {
      const { id, error } = await addPrompt({
        opens_on: date,
        prompt: text(`closes ${length}`),
        opens_at: iso(tuesdayMidnight(date)),
        closes_at: iso(tuesdayMidnight(date) + length),
      });
      check(`A prompt that closes ${label} is refused`, refused(error), why(error));
      if (id) await changePrompt(id, { opens_on: nextTuesday() });
    }
  }

  // --- Prompts: who can read them ------------------------------------------------------
  // `early` is the first one people answer, `spare` is open but never answered,
  // and `later` hasn't opened yet.
  const early = await addOpenPrompt("early");
  const spare = await addOpenPrompt("spare");
  const laterDate = nextTuesday();
  const unopened = { opens_at: "2090-01-02T14:00:00Z", closes_at: "2090-01-05T13:59:59Z" };
  const later = await addPrompt({ opens_on: laterDate, prompt: text("later"), ...unopened });
  check(
    "(Set-up) An open, an unanswered and an unopened prompt are added",
    Boolean(early.id && spare.id && later.id),
    why(early.error ?? spare.error ?? later.error),
  );

  const promptsSeen = async (client, column, value) => {
    const query = client.from("mix_prompts").select("id");
    const { data, error } = await (column ? query.eq(column, value) : query.order("opens_at", { ascending: false }));
    return { ids: (data ?? []).map((row) => row.id), error };
  };
  const everyone = [
    ["Sam", sam],
    ["Sam's friend", friend],
    ["Sam's group-mate", mate],
    ["a stranger", stranger],
  ];
  for (const [who, person] of everyone) {
    const list = await promptsSeen(person.client);
    check(
      `Open and closed prompts can be read by anyone signed in (${who})`,
      Boolean(early.id && plain.id) && list.ids.includes(early.id) && list.ids.includes(plain.id),
      list.error ? why(list.error) : `${list.ids.length} listed`,
    );
    const byId = await promptsSeen(person.client, "id", later.id);
    const byDate = await promptsSeen(person.client, "opens_on", laterDate);
    check(
      `...but not one that hasn't opened, by listing, by ID or by date (${who})`,
      Boolean(later.id) && list.ids.length > 0 && !list.ids.includes(later.id) && byId.ids.length === 0 && byDate.ids.length === 0,
      JSON.stringify({ listed: list.ids.includes(later.id), byId: byId.ids.length, byDate: byDate.ids.length }),
    );
  }

  // --- Prompts: signed-in people can't write them --------------------------------------
  {
    const { error } = await sam.client
      .from("mix_prompts")
      .insert({ opens_on: nextTuesday(), prompt: text("by Sam"), opens_at: iso(tuesdayMidnight(plainDate)), closes_at: tomorrow() });
    const { data: made } = await admin.from("mix_prompts").select("id").eq("prompt", text("by Sam"));
    createdPromptIds.push(...(made ?? []).map((row) => row.id));
    check("Signed-in people can't add prompts", refused(error) && made?.length === 0, why(error));
  }
  {
    const before = await storedPrompt(plain.id);
    for (const changes of [{ prompt: text("hacked") }, { closes_at: tomorrow() }, { opens_on: nextTuesday() }]) {
      await sam.client.from("mix_prompts").update(changes).eq("id", plain.id);
    }
    const after = await storedPrompt(plain.id);
    check("...or change them", Boolean(before) && sameJson(after, before), JSON.stringify(after));
    await sam.client.from("mix_prompts").delete().eq("id", plain.id);
    check("...or delete them (even one nobody has answered)", Boolean(before) && Boolean(await storedPrompt(plain.id)));
  }

  // --- Helpers for answers, comments and views -----------------------------------------
  const track = `Mix${runId}Song`;
  const song = (trackId = track) => ({
    spotify_track_id: trackId,
    track_name: "Mix test song",
    artist_name: "Mix test artist",
    album_name: "Mix test album",
    album_art_url: "https://i.scdn.co/image/mixtest",
    spotify_url: `https://open.spotify.com/track/${trackId}`,
    preview_url: "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/mix.m4a",
    album_colour: "#3a86ff",
    music: { v: 2, title: "Mix test song", explicit: false },
  });
  const answer = async (person, promptId, changes = {}) => {
    const { data, error } = await person.client
      .from("mix_answers")
      .insert({ prompt_id: promptId, ...song(), ...changes })
      .select("id")
      .maybeSingle();
    return { id: data?.id, error };
  };
  // For answers and comments that should be refused: these don't ask for the
  // new row back, as not being allowed to read it would look like a refusal.
  const tryToAnswer = async (person, promptId, changes = {}) =>
    (await person.client.from("mix_answers").insert({ prompt_id: promptId, ...song(), ...changes })).error;
  const tryToComment = async (person, answerId, body, extra = {}) =>
    (await person.client.from("mix_comments").insert({ answer_id: answerId, body, ...extra })).error;
  const storedAnswer = async (id) => (await admin.from("mix_answers").select("*").eq("id", id).maybeSingle()).data;
  const storedAnswers = async (promptId, person) =>
    (await admin.from("mix_answers").select("*").eq("prompt_id", promptId).eq("user_id", person.id)).data;
  const canRead = async (client, answerId) => {
    const { data, error } = await client.from("mix_answers").select("id, spotify_track_id, caption").eq("id", answerId);
    return !error && data.length === 1;
  };
  // The answer exists, and this person gets nothing of it.
  const hiddenFrom = async (client, answerId) => Boolean(await storedAnswer(answerId)) && !(await canRead(client, answerId));

  const answerers = async (client, promptId) => {
    const { data, error } = await client.rpc("mix_answerers", { p_prompt_id: promptId });
    return { rows: data ?? [], ids: (data ?? []).map((row) => row.person_id), error };
  };
  // Exactly these people, in this order.
  const answerersAre = async (person, promptId, people) => {
    const { ids, error } = await answerers(person.client, promptId);
    return !error && sameJson(ids, people.map((expected) => expected.id));
  };

  const comment = async (person, answerId, body, extra = {}) => {
    const { data, error } = await person.client
      .from("mix_comments")
      .insert({ answer_id: answerId, body, ...extra })
      .select("id")
      .maybeSingle();
    return { id: data?.id, error };
  };
  const storedComment = async (id) => (await admin.from("mix_comments").select("*").eq("id", id).maybeSingle()).data;
  const commentsBy = async (person, answerId) =>
    (await admin.from("mix_comments").select("id").eq("answer_id", answerId).eq("user_id", person.id)).data;
  const canReadComment = async (client, commentId) => {
    const { data, error } = await client.from("mix_comments").select("id, body").eq("id", commentId);
    return !error && data.length === 1;
  };
  const commentHiddenFrom = async (client, commentId) =>
    Boolean(await storedComment(commentId)) && !(await canReadComment(client, commentId));

  const view = async (person, answerId, extra = {}) =>
    (await person.client.from("mix_views").insert({ answer_id: answerId, ...extra })).error;
  const viewAgain = async (person, answerId) =>
    (
      await person.client
        .from("mix_views")
        .upsert({ answer_id: answerId }, { onConflict: "user_id,answer_id", ignoreDuplicates: true })
    ).error;
  const storedViews = async (person, answerId) =>
    (await admin.from("mix_views").select("*").eq("answer_id", answerId).eq("user_id", person.id)).data;

  // --- An open prompt only Sam has answered --------------------------------------------
  const samsEarly = await answer(sam, early.id, { caption: "Windows down" });
  {
    const row = await storedAnswer(samsEarly.id);
    check("A signed-in person can answer an open prompt, with a caption", !samsEarly.error && Boolean(row), why(samsEarly.error));
    check(
      "...as themselves, with every song field and the caption kept",
      row?.user_id === sam.id &&
        row.prompt_id === early.id &&
        row.caption === "Windows down" &&
        Object.entries(song()).every(([field, value]) => isDeepStrictEqual(row[field], value)),
      JSON.stringify(row),
    );
  }
  check("While it's open, the person who answered reads their own answer", await canRead(sam.client, samsEarly.id));
  check("...and so does a friend who hasn't answered", await canRead(friend.client, samsEarly.id));
  check("...and a group-mate who hasn't answered", await canRead(mate.client, samsEarly.id));
  check("...but not a stranger", await hiddenFrom(stranger.client, samsEarly.id));
  check("...nor a logged-out visitor", await hiddenFrom(loggedOut, samsEarly.id));
  {
    const counted = async (person) =>
      person.client.from("mix_answers").select("id", { count: "exact" }).eq("prompt_id", early.id);
    const friends = await counted(friend);
    check(
      "Listing the prompt's answers gives a friend who hasn't answered Sam's",
      !friends.error && friends.count === 1 && friends.data[0]?.id === samsEarly.id,
      friends.error ? why(friends.error) : `counted ${friends.count}`,
    );
    const strangers = await counted(stranger);
    check("...and a stranger can't even count them", !strangers.error && strangers.count === 0, strangers.error ? why(strangers.error) : `counted ${strangers.count}`);
  }

  // Who has answered, while it's open.
  {
    const { data: profile } = await admin.from("profiles").select("display_name, avatar_url").eq("id", sam.id).single();
    for (const [who, person] of [
      ["friend", friend],
      ["group-mate", mate],
    ]) {
      const { rows, error } = await answerers(person.client, early.id);
      check(
        `A ${who} who hasn't answered sees that Sam has: their ID, name and photo`,
        !error &&
          rows.length === 1 &&
          rows[0].person_id === sam.id &&
          rows[0].person_name === profile.display_name &&
          Boolean(profile.avatar_url) &&
          rows[0].person_photo === profile.avatar_url,
        error ? why(error) : JSON.stringify(rows),
      );
      check(
        `...and nothing else about the answer (${who})`,
        rows.length === 1 && Object.keys(rows[0]).sort().join() === "person_id,person_name,person_photo",
        JSON.stringify(rows[0]),
      );
    }
    check("A stranger isn't told that Sam has answered", await answerersAre(stranger, early.id, []));
    check("Sam isn't listed to themselves", await answerersAre(sam, early.id, []));
    const { error } = await answerers(loggedOut, early.id);
    check("Logged-out visitors can't ask who has answered", refused(error), why(error));
  }

  // Comments and views, while it's open.
  const samsOwnComment = await comment(sam, samsEarly.id, "Mine, for once");
  {
    const row = await storedComment(samsOwnComment.id);
    check(
      "People can comment on their own answer while it's open, as themselves",
      !samsOwnComment.error && row?.user_id === sam.id && row.body === "Mine, for once",
      why(samsOwnComment.error),
    );
  }
  // (Commenting and viewing before you answer: see "See before you answer".)
  check(
    "A friend and a group-mate who haven't answered read Sam's comment while it's open",
    (await canReadComment(friend.client, samsOwnComment.id)) && (await canReadComment(mate.client, samsOwnComment.id)),
  );
  {
    const error = await tryToComment(stranger, samsEarly.id, "Let me in");
    check(
      "A stranger can't comment on an answer while the prompt is open",
      refused(error) && (await commentsBy(stranger, samsEarly.id))?.length === 0,
      why(error),
    );
    check("...or read the comments on it", await commentHiddenFrom(stranger.client, samsOwnComment.id));
    const viewError = await view(stranger, samsEarly.id);
    check("...or record a view of it", refused(viewError) && (await storedViews(stranger, samsEarly.id))?.length === 0, why(viewError));
  }

  // --- The same prompt, closed ---------------------------------------------------------
  {
    const error = await changePrompt(early.id, { closes_at: aMinuteAgo() });
    check("(Set-up) The prompt is closed", !error && Date.parse((await storedPrompt(early.id))?.closes_at) < serverNow(), why(error));
  }
  check("Once it has closed, a friend who never answered can read the answer", await canRead(friend.client, samsEarly.id));
  check("...and so can a group-mate who never answered", await canRead(mate.client, samsEarly.id));
  check("...and the person who wrote it", await canRead(sam.client, samsEarly.id));
  check("...but not a stranger", await hiddenFrom(stranger.client, samsEarly.id));
  check("...or a logged-out visitor", await hiddenFrom(loggedOut, samsEarly.id));
  for (const [who, person] of everyone) {
    const { ids } = await promptsSeen(person.client, "id", early.id);
    check(`The prompt itself can still be read after it closes (${who})`, ids.length === 1);
  }
  {
    const error = await tryToAnswer(friend, early.id);
    check(
      "Nobody can answer a prompt that has closed",
      refused(error) && (await storedAnswers(early.id, friend))?.length === 0,
      why(error),
    );
  }
  check("After it closes, a friend who never answered still sees who has", await answerersAre(friend, early.id, [sam]));
  check("...and so does a group-mate", await answerersAre(mate, early.id, [sam]));
  check("...but not a stranger", (await answerersAre(stranger, early.id, [])) && Boolean(await storedAnswer(samsEarly.id)));

  // Comments on it. The friend and the group-mate aren't connected.
  const friendsComment = await comment(friend, samsEarly.id, "Great one");
  const matesComment = await comment(mate, samsEarly.id, "Never heard it");
  check("A friend who never answered can comment after it closes", Boolean(await storedComment(friendsComment.id)), why(friendsComment.error));
  check("...and so can a group-mate", Boolean(await storedComment(matesComment.id)), why(matesComment.error));
  check(
    "The person who wrote the answer reads all their people's comments on it",
    (await canReadComment(sam.client, samsOwnComment.id)) &&
      (await canReadComment(sam.client, friendsComment.id)) &&
      (await canReadComment(sam.client, matesComment.id)),
  );
  check(
    "A friend reads them all too, one from someone they aren't connected to included",
    (await canReadComment(friend.client, samsOwnComment.id)) &&
      (await canReadComment(friend.client, friendsComment.id)) &&
      (await canReadComment(friend.client, matesComment.id)),
  );
  check(
    "...and it's the same for a group-mate",
    (await canReadComment(mate.client, samsOwnComment.id)) &&
      (await canReadComment(mate.client, matesComment.id)) &&
      (await canReadComment(mate.client, friendsComment.id)),
  );
  {
    const error = await tryToComment(stranger, samsEarly.id, "Hello stranger");
    check(
      "A stranger can't comment after it closes",
      refused(error) && (await commentsBy(stranger, samsEarly.id))?.length === 0,
      why(error),
    );
    check("...or read any of the comments", await commentHiddenFrom(stranger.client, samsOwnComment.id));
    const viewError = await view(stranger, samsEarly.id);
    check("...or record a view", refused(viewError) && (await storedViews(stranger, samsEarly.id))?.length === 0, why(viewError));
  }

  // --- The owner can change the caption, and only the caption --------------------------
  const setCaption = async (person, answerId, caption) =>
    (await person.client.from("mix_answers").update({ caption }).eq("id", answerId)).error;
  const changesToTry = () => ({
    spotify_track_id: `Mix${runId}Other`,
    track_name: "Another song",
    artist_name: "Another artist",
    album_name: "Another album",
    album_art_url: "https://i.scdn.co/image/another",
    spotify_url: `https://open.spotify.com/track/Mix${runId}Other`,
    preview_url: "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/another.m4a",
    album_colour: "#ffaa00",
    music: { v: 2, title: "Another song" },
    prompt_id: spare.id, // open, and Sam hasn't answered it
    user_id: stranger.id, // who hasn't answered either prompt yet
    created_at: "2001-01-01T00:00:00Z",
    updated_at: "2001-01-01T00:00:00Z",
    id: randomUUID(),
  });
  const captionAndSongChecks = async (answerId, when) => {
    const original = await storedAnswer(answerId);
    {
      const error = await setCaption(sam, answerId, `Edited ${when}`);
      const row = await storedAnswer(answerId);
      check(`The owner can change their caption ${when}`, !error && row?.caption === `Edited ${when}`, why(error));
      check(
        "...which moves updated_at on, and leaves created_at alone",
        Boolean(original && row) &&
          Date.parse(row.updated_at) > Date.parse(original.updated_at) &&
          row.created_at === original.created_at,
        JSON.stringify({ before: original?.updated_at, after: row?.updated_at }),
      );
    }
    {
      const error = await setCaption(sam, answerId, null);
      const row = await storedAnswer(answerId);
      check(`The owner can clear their caption ${when}`, !error && Boolean(row) && row.caption === null, why(error));
      await setCaption(sam, answerId, "Windows down");
    }
    {
      const changed = [];
      let before = await storedAnswer(answerId);
      for (const [field, value] of Object.entries(changesToTry())) {
        await sam.client.from("mix_answers").update({ [field]: value }).eq("id", answerId);
        const after = await storedAnswer(answerId);
        if (!sameJson(after, before)) changed.push(field);
        before = after;
      }
      check(
        `The owner can't change anything else about their answer ${when}`,
        Boolean(original) && changed.length === 0,
        original ? `changed: ${changed.join(", ")}` : "there's no answer",
      );
    }
    {
      const before = await storedAnswer(answerId);
      await sam.client
        .from("mix_answers")
        .update({ caption: "Sneaky", ...song(`Mix${runId}Other`) })
        .eq("id", answerId);
      const after = await storedAnswer(answerId);
      check(
        `A new caption sent together with a new song is refused as a whole ${when}`,
        before?.caption === "Windows down" && sameJson(after, before),
        JSON.stringify({ caption: after?.caption, track: after?.spotify_track_id }),
      );
    }
    {
      for (const person of [friend, mate, stranger]) await setCaption(person, answerId, "Hacked");
      await setCaption({ client: loggedOut }, answerId, "Hacked");
      const row = await storedAnswer(answerId);
      check(
        `Nobody else can change the caption ${when} (a friend, a group-mate, a stranger or a logged-out visitor)`,
        row?.caption === "Windows down",
        row?.caption,
      );
    }
    {
      for (const person of [sam, friend, mate, stranger]) {
        await person.client.from("mix_answers").delete().eq("id", answerId);
      }
      await loggedOut.from("mix_answers").delete().eq("id", answerId);
      check(`Nobody can delete an answer ${when}, the person who wrote it included`, Boolean(await storedAnswer(answerId)));
    }
  };
  await captionAndSongChecks(samsEarly.id, "after the prompt closes");

  // --- The next prompts open -----------------------------------------------------------
  // `main` and `other` open after `early` did, and are open at the same time.
  const main = await addOpenPrompt("main");
  const other = await addOpenPrompt("other");
  check("(Set-up) Two later prompts are open", Boolean(main.id && other.id), why(main.error ?? other.error));
  check(
    "When a later prompt opens, the earlier one's answers and comments are all still there",
    Boolean(main.id) &&
      (await storedAnswers(early.id, sam))?.length === 1 &&
      Boolean(await storedComment(samsOwnComment.id)) &&
      Boolean(await storedComment(friendsComment.id)) &&
      Boolean(await storedComment(matesComment.id)),
  );
  check(
    "...and a friend and a group-mate who never answered can still read them",
    Boolean(main.id) &&
      (await canRead(friend.client, samsEarly.id)) &&
      (await canRead(mate.client, samsEarly.id)) &&
      (await canReadComment(friend.client, samsOwnComment.id)) &&
      (await canReadComment(mate.client, samsOwnComment.id)),
  );

  // --- Answers that are refused --------------------------------------------------------
  {
    const error = await tryToAnswer(sam, later.id);
    check(
      "Nobody can answer a prompt that hasn't opened",
      refused(error) && (await storedAnswers(later.id, sam))?.length === 0,
      why(error),
    );
  }
  {
    const error = await tryToAnswer(friend, main.id, { user_id: sam.id });
    check(
      "Nobody can answer in someone else's name",
      refused(error) && (await storedAnswers(main.id, sam))?.length === 0,
      why(error),
    );
  }
  for (const field of ["created_at", "updated_at"]) {
    const error = await tryToAnswer(sam, main.id, { [field]: "2001-01-01T00:00:00Z" });
    check(
      `Nobody can choose an answer's ${field}`,
      refused(error) && (await storedAnswers(main.id, sam))?.length === 0,
      why(error),
    );
  }
  const samsMain = await answer(sam, main.id, { caption: "Windows down" });
  check("(Set-up) Sam answers the main prompt", Boolean(samsMain.id), why(samsMain.error));
  {
    const error = await tryToAnswer(sam, main.id, song(`Mix${runId}Second`));
    const rows = await storedAnswers(main.id, sam);
    check(
      "A second answer to the same prompt is refused, and the first stays",
      refused(error) && rows?.length === 1 && rows[0].spotify_track_id === track,
      why(error),
    );
    await sam.client
      .from("mix_answers")
      .upsert({ prompt_id: main.id, ...song(`Mix${runId}Second`), caption: "Swapped" }, { onConflict: "user_id,prompt_id" });
    const after = await storedAnswers(main.id, sam);
    check("...and saving over it doesn't change it either", Boolean(rows?.length) && sameJson(after, rows), JSON.stringify(after));
  }

  // --- See before you answer -----------------------------------------------------------
  // A prompt only Sam answers, for what a friend and a group-mate (who aren't
  // connected to each other) can do on an answer before answering. Likes are
  // in mixLikes(), and listens and Spotify opens in mixMetrics().
  {
    const first = await addOpenPrompt("see first");
    const samsFirst = await answer(sam, first.id, { caption: "Have a listen" });
    const samsFirstComment = await comment(sam, samsFirst.id, "What do you think?");
    check("(Set-up) Sam answers another open prompt, and comments", Boolean(samsFirst.id && samsFirstComment.id), why(samsFirst.error ?? samsFirstComment.error));
    const written = {};
    for (const [who, person] of [
      ["friend", friend],
      ["group-mate", mate],
    ]) {
      const commentError = await tryToComment(person, samsFirst.id, `From the ${who}`);
      const original = (await commentsBy(person, samsFirst.id))?.[0]?.id;
      check(`A ${who} who hasn't answered can comment on Sam's answer while it's open`, !commentError && Boolean(original), why(commentError));
      const replyError = await tryToComment(person, samsFirst.id, `Reply from the ${who}`, { parent_id: samsFirstComment.id });
      const { data: replies } = await admin
        .from("mix_comments")
        .select("id, user_id")
        .eq("answer_id", samsFirst.id)
        .eq("parent_id", samsFirstComment.id)
        .eq("user_id", person.id);
      check(`...and reply to Sam's comment on it (${who})`, !replyError && replies?.length === 1, why(replyError));
      check(
        `...and read Sam's comment and their own (${who})`,
        (await canReadComment(person.client, samsFirstComment.id)) &&
          Boolean(original) &&
          (await canReadComment(person.client, original)) &&
          Boolean(replies?.[0]) &&
          (await canReadComment(person.client, replies[0].id)),
      );
      const viewError = await view(person, samsFirst.id);
      check(`...and record a view of it (${who})`, !viewError && (await storedViews(person, samsFirst.id))?.length === 1, why(viewError));
      check(`...all without having answered it (${who})`, Boolean(original) && (await storedAnswers(first.id, person))?.length === 0);
      written[who] = [original, replies?.[0]?.id];
    }
    check(
      "The friend and the group-mate read each other's comments and replies, though they aren't connected",
      (await canReadComment(friend.client, written["group-mate"][0])) &&
        (await canReadComment(friend.client, written["group-mate"][1])) &&
        (await canReadComment(mate.client, written.friend[0])) &&
        (await canReadComment(mate.client, written.friend[1])),
    );
    const strangersReply = await tryToComment(stranger, samsFirst.id, "Hello stranger", { parent_id: samsFirstComment.id });
    check(
      "A stranger still can't reply to a comment on Sam's answer",
      refused(strangersReply) && (await commentsBy(stranger, samsFirst.id))?.length === 0,
      why(strangersReply),
    );
  }

  // The friend and the group-mate answer the other prompt first, the friend
  // before the group-mate.
  const samsMainComment = await comment(sam, samsMain.id, "On repeat");
  const friendsOther = await answer(friend, other.id);
  const matesOther = await answer(mate, other.id);
  {
    const row = await storedAnswer(friendsOther.id);
    check("An answer doesn't need a caption", !friendsOther.error && Boolean(row) && row.caption === null, why(friendsOther.error));
  }
  check("(Set-up) The group-mate answers the other prompt too", Boolean(matesOther.id), why(matesOther.error));
  check(
    "Sam, who hasn't answered the other prompt, reads their friend's and group-mate's answers to it",
    (await canRead(sam.client, friendsOther.id)) && (await canRead(sam.client, matesOther.id)),
  );
  check(
    "...and sees who has answered it, earliest first (the friend, then the group-mate)",
    await answerersAre(sam, other.id, [friend, mate]),
    JSON.stringify((await answerers(sam.client, other.id)).rows.map((row) => row.person_name)),
  );
  const samsOther = await answer(sam, other.id);
  check(
    "Once Sam answers it too, Sam still reads both of theirs",
    Boolean(samsOther.id) && (await canRead(sam.client, friendsOther.id)) && (await canRead(sam.client, matesOther.id)),
    why(samsOther.error),
  );
  check(
    "One person's answers to two different prompts are both kept",
    (await storedAnswers(main.id, sam))?.length === 1 && (await storedAnswers(other.id, sam))?.length === 1,
  );

  // The owner's checks again, on an open prompt nobody else has answered yet.
  await captionAndSongChecks(samsMain.id, "while the prompt is open");
  {
    const error = await setCaption(sam, samsMain.id, "x".repeat(151));
    check(
      "Captions over 150 characters are refused",
      refused(error) && (await storedAnswer(samsMain.id))?.caption === "Windows down",
      why(error),
    );
    const fits = await setCaption(sam, samsMain.id, "x".repeat(150));
    check("Captions of exactly 150 characters are fine", !fits && (await storedAnswer(samsMain.id))?.caption === "x".repeat(150), why(fits));
    await setCaption(sam, samsMain.id, "Windows down");
  }

  // What the secret key can and can't change.
  for (const [field, value] of [
    ["spotify_track_id", `Mix${runId}Other`],
    ["prompt_id", spare.id],
    ["user_id", stranger.id],
  ]) {
    const before = await storedAnswer(samsMain.id);
    await admin.from("mix_answers").update({ [field]: value }).eq("id", samsMain.id);
    const after = await storedAnswer(samsMain.id);
    check(
      `Not even the secret key can change an answer's ${field}`,
      Boolean(before) && after?.[field] === before[field],
      JSON.stringify(after?.[field]),
    );
  }
  {
    const details = {
      preview_url: "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/filled.m4a",
      album_colour: "#112233",
      music: { v: 2, title: "Filled in later" },
    };
    const { error } = await admin.from("mix_answers").update(details).eq("id", samsMain.id);
    const row = await storedAnswer(samsMain.id);
    check(
      "...but it can fill in the other song details, as the maintenance scripts do",
      !error && Boolean(row) && Object.entries(details).every(([field, value]) => isDeepStrictEqual(row[field], value)),
      why(error),
    );
  }

  // Now they answer the main prompt: the group-mate first this time, then the
  // friend, with the same song as Sam.
  const matesMain = await answer(mate, main.id, song(`Mix${runId}Mate`));
  check("Once a group-mate has answered, they can still read Sam's answer", Boolean(matesMain.id) && (await canRead(mate.client, samsMain.id)), why(matesMain.error));
  check("...and so can a friend who hasn't", await canRead(friend.client, samsMain.id));
  check("...but not the group-mate's, as they aren't connected", await hiddenFrom(friend.client, matesMain.id));
  const friendsMain = await answer(friend, main.id);
  check("Once the friend has answered, they can still read it", Boolean(friendsMain.id) && (await canRead(friend.client, samsMain.id)), why(friendsMain.error));
  {
    const [samsRow, friendsRow] = [await storedAnswer(samsMain.id), await storedAnswer(friendsMain.id)];
    check(
      "Two people answering with the same song are both kept",
      Boolean(samsRow && friendsRow) && samsRow.spotify_track_id === track && friendsRow.spotify_track_id === track,
    );
  }
  check(
    "Sam reads their friend's and their group-mate's answers",
    (await canRead(sam.client, friendsMain.id)) && (await canRead(sam.client, matesMain.id)),
  );
  check(
    "The friend and the group-mate, who aren't connected, can't read each other's",
    (await hiddenFrom(friend.client, matesMain.id)) && (await hiddenFrom(mate.client, friendsMain.id)),
  );
  const strangersMain = await answer(stranger, main.id);
  check(
    "A stranger can answer, but still can't read Sam's answer",
    Boolean(strangersMain.id) && (await hiddenFrom(stranger.client, samsMain.id)),
    why(strangersMain.error),
  );
  check("...and Sam can't read the stranger's", await hiddenFrom(sam.client, strangersMain.id));
  check(
    "Sam sees who has answered, earliest first (the group-mate, then the friend), without themselves or the stranger",
    await answerersAre(sam, main.id, [mate, friend]),
    JSON.stringify((await answerers(sam.client, main.id)).rows.map((row) => row.person_name)),
  );
  check(
    "The friend and the group-mate, having answered, see only Sam there",
    (await answerersAre(friend, main.id, [sam])) && (await answerersAre(mate, main.id, [sam])),
  );
  check("The stranger, having answered, sees nobody there", Boolean(strangersMain.id) && (await answerersAre(stranger, main.id, [])));

  // --- A prompt that hasn't opened, and its answers ------------------------------------
  {
    // Opened for a moment so that Sam and the friend can answer it, then not
    // open again.
    await changePrompt(later.id, { opens_at: iso(tuesdayMidnight(laterDate)), closes_at: tomorrow() });
    const { ids } = await promptsSeen(stranger.client, "id", later.id);
    check("Once a prompt opens, anyone signed in can read it", Boolean(later.id) && ids.length === 1);
    const friendsLater = await answer(friend, later.id);
    const samsLater = await answer(sam, later.id);
    const samsLaterComment = await comment(sam, samsLater.id, "Too soon");
    const whileOpen = await answerersAre(sam, later.id, [friend]);
    const backError = await changePrompt(later.id, unopened);
    check(
      "(Set-up) Sam and the friend have answered a prompt that isn't open any more",
      !backError && Boolean(friendsLater.id && samsLater.id && samsLaterComment.id) && Date.parse((await storedPrompt(later.id))?.opens_at) > serverNow(),
      why(backError ?? friendsLater.error ?? samsLater.error ?? samsLaterComment.error),
    );
    check(
      "Answers to a prompt that hasn't opened stay hidden, even between two friends who have both answered it",
      (await hiddenFrom(friend.client, samsLater.id)) && (await hiddenFrom(sam.client, friendsLater.id)),
    );
    check(
      "...and from a group-mate, a stranger and a logged-out visitor",
      (await hiddenFrom(mate.client, samsLater.id)) && (await hiddenFrom(stranger.client, samsLater.id)) && (await hiddenFrom(loggedOut, samsLater.id)),
    );
    check(
      "...and so do the comments on them",
      (await commentHiddenFrom(friend.client, samsLaterComment.id)) &&
        (await commentHiddenFrom(mate.client, samsLaterComment.id)) &&
        (await commentHiddenFrom(stranger.client, samsLaterComment.id)),
    );
    for (const [who, person] of [
      ["the friend, who answered it", friend],
      ["a group-mate, who didn't", mate],
    ]) {
      const commentError = await tryToComment(person, samsLater.id, "Too soon for me");
      const viewError = await view(person, samsLater.id);
      check(
        `Nobody can comment on an answer to it, or record a view (${who})`,
        refused(commentError) &&
          refused(viewError) &&
          (await commentsBy(person, samsLater.id))?.length === 0 &&
          (await storedViews(person, samsLater.id))?.length === 0,
        `${why(commentError)}; ${why(viewError)}`,
      );
    }
    const { rows, error } = await answerers(sam.client, later.id);
    check(
      "Nobody is listed for a prompt that hasn't opened",
      Boolean(friendsLater.id) && whileOpen && !error && rows.length === 0,
      error ? why(error) : JSON.stringify({ answered: Boolean(friendsLater.id), whileOpen, rows: rows.length }),
    );
    const unknown = await answerers(sam.client, randomUUID());
    check("...or for one that doesn't exist", !unknown.error && unknown.rows.length === 0, why(unknown.error));
  }

  // --- The limits on each song field (the same as picks) -------------------------------
  {
    const limits = await addOpenPrompt("limits");
    // {"p": "…", "v": 1} is how the database writes it: 17 bytes round the text.
    const musicOfSize = (bytes) => ({ p: "x".repeat(bytes - 17), v: 1 });
    const cover = "https://i.scdn.co/image/";
    const preview = "https://audio-ssl.itunes.apple.com/";
    for (const [label, changes] of [
      ["no track ID", { spotify_track_id: null }],
      ["an empty track ID", { spotify_track_id: "" }],
      ["a track ID with other characters in it", { spotify_track_id: "Mix-test!" }],
      ["a track ID over 64 characters", { spotify_track_id: "x".repeat(65) }],
      ["no title", { track_name: null }],
      ["an empty title", { track_name: "" }],
      ["a title over 500 characters", { track_name: "x".repeat(501) }],
      ["no artist", { artist_name: null }],
      ["an empty artist", { artist_name: "" }],
      ["an artist over 1000 characters", { artist_name: "x".repeat(1001) }],
      ["no album", { album_name: null }],
      ["an album over 500 characters", { album_name: "x".repeat(501) }],
      ["album art from somewhere other than Spotify", { album_art_url: "https://example.com/cover.jpg" }],
      ["an album art address over 1000 characters", { album_art_url: cover.padEnd(1001, "x") }],
      ["no Spotify link", { spotify_url: null }],
      ["a Spotify link that goes elsewhere", { spotify_url: `https://example.com/track/${track}` }],
      ["a preview from somewhere other than Apple", { preview_url: "https://example.com/song.m4a" }],
      ["a preview address over 1000 characters", { preview_url: preview.padEnd(1001, "x") }],
      ["an album colour in words", { album_colour: "red" }],
      ["an album colour in capitals", { album_colour: "#FFAA00" }],
      ["song details that are a list", { music: [{ v: 2 }] }],
      ["song details without a version", { music: { title: "Mix test song" } }],
      ["song details over 8 KB", { music: musicOfSize(8193) }],
      ["a caption over 150 characters", { caption: "x".repeat(151) }],
    ]) {
      const { id, error } = await answer(sam, limits.id, changes);
      check(`An answer with ${label} is refused`, refused(error), why(error));
      if (id) await admin.from("mix_answers").delete().eq("id", id); // so the next one is judged on its own field
    }
    const longest = {
      spotify_track_id: "x".repeat(64),
      track_name: "x".repeat(500),
      artist_name: "x".repeat(1000),
      album_name: "x".repeat(500),
      album_art_url: cover.padEnd(1000, "x"),
      spotify_url: `https://open.spotify.com/track/${"x".repeat(64)}`,
      preview_url: preview.padEnd(1000, "x"),
      music: musicOfSize(8192),
      caption: "x".repeat(150),
    };
    const { id, error } = await answer(sam, limits.id, longest);
    const row = await storedAnswer(id);
    check(
      "An answer with every field at its longest is fine",
      !error && Boolean(row) && Object.entries(longest).every(([field, value]) => isDeepStrictEqual(row[field], value)),
      why(error),
    );
    const bare = { album_name: "", album_art_url: null, preview_url: null, album_colour: null, music: null };
    const second = await answer(friend, limits.id, bare);
    const bareRow = await storedAnswer(second.id);
    check(
      "...and so is one with no album name, cover, preview, colour or song details",
      !second.error && Boolean(bareRow) && Object.entries(bare).every(([field, value]) => bareRow[field] === value),
      why(second.error),
    );
  }

  // --- Comments ------------------------------------------------------------------------
  const friendsMainComment = await comment(friend, samsMain.id, "Snap!");
  const matesMainComment = await comment(mate, samsMain.id, "New to me");
  const samOnFriends = await comment(sam, friendsMain.id, "Snap to you too");
  check(
    "While the prompt is open, people who have answered can comment on their people's answers",
    Boolean(
      (await storedComment(friendsMainComment.id)) &&
        (await storedComment(matesMainComment.id)) &&
        (await storedComment(samOnFriends.id)),
    ),
    why(friendsMainComment.error ?? matesMainComment.error ?? samOnFriends.error),
  );
  check(
    "...and read Sam's comment on Sam's answer",
    (await canReadComment(friend.client, samsMainComment.id)) && (await canReadComment(mate.client, samsMainComment.id)),
  );
  check(
    "A comment by someone you're connected to is hidden if you can't read the answer it's on",
    (await canReadComment(friend.client, samOnFriends.id)) && (await commentHiddenFrom(mate.client, samOnFriends.id)),
  );
  check(
    "A comment by someone you aren't connected to shows on an answer you can read",
    (await canReadComment(sam.client, matesMainComment.id)) &&
      (await canReadComment(friend.client, matesMainComment.id)) &&
      (await canReadComment(mate.client, friendsMainComment.id)),
  );
  {
    const error = await tryToComment(stranger, samsMain.id, "I answered too");
    check(
      "A stranger who has answered still can't comment on Sam's answer",
      refused(error) && (await commentsBy(stranger, samsMain.id))?.length === 0,
      why(error),
    );
    check("...or read the comments on it", await commentHiddenFrom(stranger.client, samsMainComment.id));
  }
  {
    const before = await commentsBy(sam, samsMain.id);
    const error = await tryToComment(friend, samsMain.id, "Pretending to be Sam", { user_id: sam.id });
    check(
      "Nobody can comment in someone else's name",
      refused(error) && before?.length === 1 && (await commentsBy(sam, samsMain.id))?.length === 1,
      why(error),
    );
  }
  {
    const before = await commentsBy(friend, samsMain.id);
    for (const [label, body, extra] of [
      ["over 500 characters", "x".repeat(501), {}],
      ["that's empty", "", {}],
      ["that's blank", " \n\t ", {}],
      ["with a chosen created_at", "Backdated", { created_at: "2001-01-01T00:00:00Z" }],
    ]) {
      const error = await tryToComment(friend, samsMain.id, body, extra);
      check(`A comment ${label} is refused`, refused(error), why(error));
    }
    check("...and none of those were kept", before?.length === 1 && (await commentsBy(friend, samsMain.id))?.length === 1);
    const { id, error } = await comment(friend, samsMain.id, "x".repeat(500));
    check("A comment of exactly 500 characters is fine", !error && (await storedComment(id))?.body === "x".repeat(500), why(error));
  }
  {
    const before = await storedComment(friendsMainComment.id);
    for (const person of [friend, sam, mate, stranger]) {
      await person.client.from("mix_comments").update({ body: "Edited" }).eq("id", friendsMainComment.id);
      await person.client.from("mix_comments").update({ created_at: "2001-01-01T00:00:00Z" }).eq("id", friendsMainComment.id);
    }
    check(
      "Nobody can change a comment, the person who wrote it included",
      Boolean(before) && sameJson(await storedComment(friendsMainComment.id), before),
    );
    for (const person of [friend, sam, mate, stranger]) {
      await person.client.from("mix_comments").delete().eq("id", friendsMainComment.id);
    }
    check(
      "...or delete it, nor can the person whose answer it's on",
      Boolean(before) && Boolean(await storedComment(friendsMainComment.id)),
    );
  }

  // --- Views ---------------------------------------------------------------------------
  {
    const error = await view(friend, samsMain.id);
    const first = await storedViews(friend, samsMain.id);
    check("A friend can record that they've viewed an answer they can read", !error && first?.length === 1, why(error));
    const again = await viewAgain(friend, samsMain.id);
    check(
      "Recording it again, ignoring duplicates, succeeds and keeps the first viewed_at",
      !again && first?.length === 1 && sameJson(await storedViews(friend, samsMain.id), first),
      why(again),
    );
    const twice = await view(friend, samsMain.id);
    check(
      "There's only ever one row per person per answer",
      refused(twice) && (await storedViews(friend, samsMain.id))?.length === 1,
      why(twice),
    );
  }
  {
    const error = await view(friend, samsMain.id, { user_id: mate.id });
    check(
      "Nobody can record a view in someone else's name",
      refused(error) && (await storedViews(mate, samsMain.id))?.length === 0,
      why(error),
    );
    const chosen = await view(mate, samsMain.id, { viewed_at: "2001-01-01T00:00:00Z" });
    check("Nobody can choose viewed_at", refused(chosen) && (await storedViews(mate, samsMain.id))?.length === 0, why(chosen));
    // As the app will: ignoring duplicates from the start.
    const first = await viewAgain(mate, samsMain.id);
    check("A group-mate can record a view too", !first && (await storedViews(mate, samsMain.id))?.length === 1, why(first));
    const own = await view(sam, samsMain.id);
    check("...and so can the person who wrote the answer", !own && (await storedViews(sam, samsMain.id))?.length === 1, why(own));
    const closed = await view(friend, samsEarly.id);
    check(
      "An answer to a closed prompt can be viewed by a friend who never answered it",
      !closed && (await storedViews(friend, samsEarly.id))?.length === 1,
      why(closed),
    );
  }
  {
    const error = await view(stranger, samsMain.id);
    check(
      "A stranger who has answered still can't record a view of Sam's answer",
      refused(error) && (await storedViews(stranger, samsMain.id))?.length === 0,
      why(error),
    );
    const crossed = await view(friend, matesMain.id);
    check(
      "...nor can Sam's friend of Sam's group-mate's answer",
      refused(crossed) && (await storedViews(friend, matesMain.id))?.length === 0,
      why(crossed),
    );
  }
  for (const [who, person, expected] of [
    ["The person who wrote the answer", sam, [sam]],
    ["A friend", friend, [friend]],
    ["A group-mate", mate, [mate]],
    ["A stranger", stranger, []],
  ]) {
    const { data, error } = await person.client.from("mix_views").select("user_id").eq("answer_id", samsMain.id);
    const { data: all } = await admin.from("mix_views").select("user_id").eq("answer_id", samsMain.id);
    check(
      `${who} reads only their own views of it (3 people have viewed it)`,
      !error && all?.length === 3 && sameJson(data.map((row) => row.user_id), expected.map((viewer) => viewer.id)),
      error ? why(error) : JSON.stringify({ read: data.length, stored: all?.length }),
    );
  }
  {
    const before = await storedViews(friend, samsMain.id);
    for (const person of [friend, sam]) {
      await person.client
        .from("mix_views")
        .update({ viewed_at: "2001-01-01T00:00:00Z" })
        .eq("answer_id", samsMain.id)
        .eq("user_id", friend.id);
    }
    await friend.client
      .from("mix_views")
      .upsert({ answer_id: samsMain.id, viewed_at: "2001-01-01T00:00:00Z" }, { onConflict: "user_id,answer_id" });
    check("Nobody can change a view, their own included", before?.length === 1 && sameJson(await storedViews(friend, samsMain.id), before));
    for (const person of [friend, sam]) {
      await person.client.from("mix_views").delete().eq("answer_id", samsMain.id).eq("user_id", friend.id);
    }
    check("...or delete one", before?.length === 1 && (await storedViews(friend, samsMain.id))?.length === 1);
  }

  // --- Logged-out visitors -------------------------------------------------------------
  for (const table of ["mix_prompts", "mix_answers", "mix_comments", "mix_views"]) {
    const { data: stored } = await admin.from(table).select("*").limit(1);
    const { data, error } = await loggedOut.from(table).select("*");
    check(`Logged-out visitors can't read ${table}`, stored?.length === 1 && (Boolean(error) || data.length === 0), `${data?.length} read`);
  }
  {
    const { error } = await loggedOut
      .from("mix_prompts")
      .insert({ opens_on: nextTuesday(), prompt: text("logged out"), opens_at: iso(tuesdayMidnight(plainDate)), closes_at: tomorrow() });
    const { data: made } = await admin.from("mix_prompts").select("id").eq("prompt", text("logged out"));
    createdPromptIds.push(...(made ?? []).map((row) => row.id));
    const before = await storedPrompt(spare.id);
    await loggedOut.from("mix_prompts").update({ prompt: text("hacked") }).eq("id", spare.id);
    await loggedOut.from("mix_prompts").delete().eq("id", spare.id);
    check(
      "...or add, change or delete prompts",
      refused(error) && made?.length === 0 && Boolean(before) && sameJson(await storedPrompt(spare.id), before),
      why(error),
    );
  }
  {
    const error = await tryToAnswer({ client: loggedOut }, spare.id, { user_id: sam.id });
    check("...or answer one", refused(error) && (await storedAnswers(spare.id, sam))?.length === 0, why(error));
  }
  {
    const commentBefore = await storedComment(samsOwnComment.id);
    const error = await tryToComment({ client: loggedOut }, samsEarly.id, "Logged out", { user_id: stranger.id });
    await loggedOut.from("mix_comments").update({ body: "Hacked" }).eq("id", samsOwnComment.id);
    await loggedOut.from("mix_comments").delete().eq("id", samsOwnComment.id);
    check(
      "...or add, change or delete comments",
      refused(error) &&
        (await commentsBy(stranger, samsEarly.id))?.length === 0 &&
        Boolean(commentBefore) &&
        sameJson(await storedComment(samsOwnComment.id), commentBefore),
      why(error),
    );
    const viewBefore = await storedViews(friend, samsEarly.id);
    const viewError = await view({ client: loggedOut }, samsEarly.id, { user_id: stranger.id });
    await loggedOut.from("mix_views").update({ viewed_at: "2001-01-01T00:00:00Z" }).eq("answer_id", samsEarly.id);
    await loggedOut.from("mix_views").delete().eq("answer_id", samsEarly.id);
    check(
      "...or add, change or delete views",
      refused(viewError) &&
        (await storedViews(stranger, samsEarly.id))?.length === 0 &&
        viewBefore?.length === 1 &&
        sameJson(await storedViews(friend, samsEarly.id), viewBefore),
      why(viewError),
    );
  }

  // --- Disconnecting, connecting again, and deleting an account ------------------------
  {
    const leaver = await createTestPerson("MixLeaver");
    await addFriend(leaver, sam.code);
    const leaversMain = await answer(leaver, main.id, song(`Mix${runId}Leaver`));
    const leaversComment = await comment(leaver, samsMain.id, "From the leaver");
    const samOnLeavers = await comment(sam, leaversMain.id, "Nice, leaver");
    const viewErrors = [await view(leaver, samsMain.id), await view(sam, leaversMain.id)];
    // What each of them sees of the other: answers, comments (on both
    // answers) and who has answered.
    const seen = async () => [
      await canRead(sam.client, leaversMain.id),
      await canRead(leaver.client, samsMain.id),
      await canReadComment(sam.client, leaversComment.id),
      await canReadComment(sam.client, samOnLeavers.id),
      await canReadComment(leaver.client, samsMainComment.id),
      await canReadComment(leaver.client, leaversComment.id),
      await canReadComment(leaver.client, samOnLeavers.id),
      (await answerers(sam.client, main.id)).ids.includes(leaver.id),
      (await answerers(leaver.client, main.id)).ids.includes(sam.id),
    ];
    const asFriends = await seen();
    check(
      "Two friends who have both answered see each other's answers and comments, and that the other has answered",
      viewErrors.every((error) => !error) && asFriends.every(Boolean),
      JSON.stringify(asFriends),
    );
    check("...with the newest answer listed last", await answerersAre(sam, main.id, [mate, friend, leaver]));

    await leaver.client.rpc("remove_friend", { p_friend_id: sam.id });
    const apart = await seen();
    // Everyone sees every comment on their own answer, whoever wrote it.
    const onOwnAnswer = [false, false, true, false, false, false, true, false, false];
    check(
      "Once they're no longer connected, they see only the other's comment on their own answer (not their own comments on the other's)",
      asFriends.every(Boolean) && !(await areFriends(sam.id, leaver.id)) && sameJson(apart, onOwnAnswer),
      JSON.stringify(apart),
    );
    check(
      "...though nothing was removed",
      Boolean(
        (await storedAnswer(leaversMain.id)) && (await storedComment(leaversComment.id)) && (await storedComment(samOnLeavers.id)),
      ) && (await storedViews(leaver, samsMain.id))?.length === 1,
    );

    // Connected again, through Sam's group this time.
    const { data: samsGroup } = await admin
      .from("groups")
      .select("id, invite_code")
      .eq("name", `${TEST_GROUP_PREFIX} ${runId} Sam`)
      .single();
    await joinGroup(leaver, samsGroup.invite_code);
    const asGroupMates = await seen();
    check(
      "Connecting again (through a group this time) brings it all back",
      (await isMember(samsGroup.id, leaver.id)) && asGroupMates.every(Boolean),
      JSON.stringify(asGroupMates),
    );

    await deletePerson(leaver);
    const { data: answersLeft } = await admin.from("mix_answers").select("id").eq("user_id", leaver.id);
    const { data: commentsLeft } = await admin.from("mix_comments").select("id").eq("user_id", leaver.id);
    const { data: viewsLeft } = await admin.from("mix_views").select("answer_id").eq("user_id", leaver.id);
    check(
      "Deleting an account deletes its answers, comments and views, even when others have commented on them",
      Boolean(leaversMain.id && leaversComment.id) &&
        (await actualName(leaver.id)) === null &&
        answersLeft?.length === 0 &&
        commentsLeft?.length === 0 &&
        viewsLeft?.length === 0,
      JSON.stringify({ answers: answersLeft?.length, comments: commentsLeft?.length, views: viewsLeft?.length }),
    );
    check(
      "...and leaves everyone else's alone",
      Boolean(
        (await storedAnswer(samsMain.id)) &&
          (await storedAnswer(friendsMain.id)) &&
          (await storedComment(samsMainComment.id)) &&
          (await storedComment(friendsMainComment.id)),
      ) && (await storedViews(friend, samsMain.id))?.length === 1,
    );
  }

  // --- A closed prompt, for people who answered it ------------------------------------------
  {
    const everything = async () => ({
      answers: (await admin.from("mix_answers").select("id").eq("prompt_id", main.id).order("id")).data,
      comments: (await admin.from("mix_comments").select("id").eq("answer_id", samsMain.id).order("id")).data,
      views: (await admin.from("mix_views").select("user_id").eq("answer_id", samsMain.id).order("user_id")).data,
    });
    const before = await everything();
    const error = await changePrompt(main.id, { closes_at: aMinuteAgo() });
    check(
      "Nothing is removed when a prompt closes",
      !error && before.answers?.length === 4 && before.comments?.length === 4 && before.views?.length === 3 && sameJson(await everything(), before),
      error ? why(error) : JSON.stringify(Object.values(before).map((rows) => rows?.length)),
    );
    check(
      "After it closes, a friend and a group-mate who answered can still read Sam's answer, and Sam theirs",
      (await canRead(friend.client, samsMain.id)) &&
        (await canRead(mate.client, samsMain.id)) &&
        (await canRead(sam.client, friendsMain.id)) &&
        (await canRead(sam.client, matesMain.id)),
    );
    check(
      "...but people who aren't connected still can't read each other's",
      (await hiddenFrom(stranger.client, samsMain.id)) &&
        (await hiddenFrom(sam.client, strangersMain.id)) &&
        (await hiddenFrom(friend.client, matesMain.id)) &&
        (await hiddenFrom(mate.client, friendsMain.id)),
    );
    check(
      "...and everyone who answered still sees which of their people have",
      (await answerersAre(sam, main.id, [mate, friend])) &&
        (await answerersAre(friend, main.id, [sam])) &&
        (await answerersAre(mate, main.id, [sam])) &&
        (await answerersAre(stranger, main.id, [])),
    );
  }

  // --- Deleting a prompt ---------------------------------------------------------------
  {
    const { error } = await admin.from("mix_prompts").delete().eq("id", main.id);
    check(
      "A prompt with answers can't be deleted, even with the secret key, and its answers stay",
      refused(error) &&
        Boolean(await storedPrompt(main.id)) &&
        Boolean((await storedAnswer(samsMain.id)) && (await storedAnswer(friendsMain.id)) && (await storedAnswer(matesMain.id))),
      why(error),
    );
  }
}

// Midweek Mix likes (mix_likes: answer_id, user_id, created_at; one per
// person per answer). You see a like only if you can see the answer (the
// mix_answers rules: your own, or your people's once the prompt has opened,
// whether or not you've answered it), and then you see every like on it,
// connected to the liker or not. You like only as yourself, only an answer you can see, and never your own; you unlike
// only your own likes, and likes can't be changed. An answer or account that
// goes takes its likes with it.
//
// It reuses whoCanSeeWhat()'s Sam, Sam's friend, Sam's group-mate (not
// connected to the friend) and a stranger to Sam, plus two new accounts: a
// fan (Sam's friend, who likes Sam's answer, unfriends Sam and is then
// deleted) and a friend of both Sam and Sam's friend who never answers. Its
// prompts are filed under free Tuesdays from 1990 to 1995 (so they're never
// anyone's current mix), and removed at the end (cleanUp).
// Replies to comments (comments.parent_id and mix_comments.parent_id): a
// reply is a comment that answers an original comment on the same pick or
// answer, one level deep. You see every reply on a pick or answer you can
// see, and can reply to any original comment there, as yourself, on the same
// pick or answer.
// On picks, deleting a comment deletes its replies; Midweek Mix comments and
// replies can't be deleted. Uses whoCanSeeWhat()'s Sam, friend, group-mate
// (connected to Sam, not to each other) and stranger.
const REPLY_NOT_THERE = ["PGRST202", "PGRST204", "PGRST205", "42P01", "42703", "42883"];
// Turned away by the rules, rather than because the column doesn't exist yet.
const replyRefused = (error) => Boolean(error) && !REPLY_NOT_THERE.includes(error.code);
const replyWhy = (error) => (error ? `${error.code}: ${error.message}` : "no error");

async function commentReplies(seeing) {
  console.log("\nReplies to comments on picks");
  try {
    await commentRepliesChecks(seeing);
  } catch (error) {
    check("The replies-on-picks checks ran to the end", false, error.message);
  }
}

async function commentRepliesChecks({ sam, friend, groupMate: mate, stranger }) {
  const text = (label) => `Replies ${runId} ${label}`;
  // Two older revealed picks of Sam's of their own, so nothing else's counts change.
  const { data: picks, error: picksError } = await admin
    .from("picks")
    .insert([
      { ...testPick(new Date(serverNow() - 15 * DAY)), user_id: sam.id },
      { ...testPick(new Date(serverNow() - 22 * DAY)), user_id: sam.id },
    ])
    .select("id, reveal_at");
  if (picksError) throw new Error(`Couldn't add Sam's picks for the replies: ${picksError.message}`);
  const [pick, otherPick] = picks.sort((x, y) => Date.parse(y.reveal_at) - Date.parse(x.reveal_at));

  try {
    // Writing as a person (never asking for the row back, as not being
    // allowed to read it would look like a refusal), and reading what's
    // really stored with the secret key (null if it isn't there).
    const say = async (person, pickId, label, extra = {}) =>
      (await person.client.from("comments").insert({ pick_id: pickId, body: text(label), ...extra })).error;
    const stored = async (label) =>
      (await admin.from("comments").select("id, pick_id, user_id, parent_id").eq("body", text(label)).maybeSingle()).data;
    const stillThere = async (id) => Boolean(id) && Boolean((await admin.from("comments").select("id").eq("id", id).maybeSingle()).data);
    const sees = async (client, id) => {
      const { data, error } = await client.from("comments").select("id").eq("id", id);
      return !error && data.length === 1;
    };

    // --- Original comments to reply to ---------------------------------------------------
    await say(sam, pick.id, "Sam's comment");
    await say(friend, pick.id, "Friend's comment");
    const samsComment = await stored("Sam's comment");
    const friendsComment = await stored("Friend's comment");
    if (!samsComment || !friendsComment) throw new Error("Couldn't add the comments to reply to.");

    // --- Replying -------------------------------------------------------------------------
    for (const [who, person, label] of [
      ["A friend", friend, "Friend's reply to Sam"],
      ["A group-mate", mate, "Group-mate's reply to Sam"],
    ]) {
      const error = await say(person, pick.id, label, { parent_id: samsComment.id });
      const row = await stored(label);
      check(
        `${who} can reply to Sam's comment on Sam's pick, as themselves`,
        !error && row?.parent_id === samsComment.id && row?.user_id === person.id && row?.pick_id === pick.id,
        replyWhy(error),
      );
    }
    {
      const error = await say(sam, pick.id, "Sam's reply to friend", { parent_id: friendsComment.id });
      const row = await stored("Sam's reply to friend");
      check("Sam can reply to their friend's comment on their own pick", !error && row?.parent_id === friendsComment.id, replyWhy(error));
    }
    const friendsReply = await stored("Friend's reply to Sam");
    const matesReply = await stored("Group-mate's reply to Sam");
    const samsReply = await stored("Sam's reply to friend");
    {
      const error = await say(stranger, pick.id, "Stranger's reply", { parent_id: samsComment.id });
      check(
        "A stranger can't reply to Sam's comment",
        replyRefused(error) && (await stored("Stranger's reply")) === null,
        replyWhy(error),
      );
    }
    {
      const { error } = await loggedOut.from("comments").insert({ pick_id: pick.id, body: text("Logged out"), parent_id: samsComment.id });
      check(
        "Logged-out visitors can't reply",
        replyRefused(error) && (await stored("Logged out")) === null,
        replyWhy(error),
      );
    }
    {
      const error = await say(mate, pick.id, "Group-mate's reply to friend", { parent_id: friendsComment.id });
      const row = await stored("Group-mate's reply to friend");
      check(
        "A group-mate can reply to a comment by someone they aren't connected to (Sam's friend's), as themselves",
        !error && row?.parent_id === friendsComment.id && row?.user_id === mate.id,
        replyWhy(error),
      );
    }
    {
      const error = await say(friend, pick.id, "Reply to a reply", { parent_id: samsReply?.id });
      check(
        "Nobody can reply to a reply (replies are one level deep)",
        Boolean(samsReply) && replyRefused(error) && (await stored("Reply to a reply")) === null,
        replyWhy(error),
      );
    }
    {
      const error = await say(friend, otherPick.id, "Reply on another pick", { parent_id: samsComment.id });
      check(
        "A reply can only be on the same pick as the comment it answers",
        replyRefused(error) && (await stored("Reply on another pick")) === null,
        replyWhy(error),
      );
    }
    {
      const error = await say(friend, pick.id, "Reply as Sam", { parent_id: friendsComment.id, user_id: sam.id });
      check(
        "Nobody can reply in someone else's name",
        replyRefused(error) && (await stored("Reply as Sam")) === null,
        replyWhy(error),
      );
    }

    // --- Who sees which replies -------------------------------------------------------------
    const allThere = Boolean(friendsReply && matesReply && samsReply);
    check(
      "Sam sees every reply on their pick",
      allThere && (await sees(sam.client, friendsReply.id)) && (await sees(sam.client, matesReply.id)) && (await sees(sam.client, samsReply.id)),
    );
    check(
      "Sam's friend sees every reply there too, the group-mate's included (they aren't connected)",
      allThere &&
        (await sees(friend.client, samsReply.id)) &&
        (await sees(friend.client, friendsReply.id)) &&
        (await sees(friend.client, matesReply.id)),
    );
    check(
      "...and so does the group-mate, Sam's reply to Sam's friend included",
      allThere && (await sees(mate.client, samsReply.id)) && (await sees(mate.client, friendsReply.id)) && (await sees(mate.client, matesReply.id)),
    );
    check(
      "A stranger sees none of the replies",
      allThere &&
        !(await sees(stranger.client, friendsReply.id)) &&
        !(await sees(stranger.client, matesReply.id)) &&
        !(await sees(stranger.client, samsReply.id)),
    );
    {
      const { data, error } = await loggedOut.from("comments").select("id").eq("pick_id", pick.id);
      check("Logged-out visitors see no replies", allThere && (Boolean(error) || data.length === 0));
    }

    // --- Deleting ------------------------------------------------------------------------------
    {
      await say(friend, pick.id, "Friend's second reply", { parent_id: samsComment.id });
      const second = await stored("Friend's second reply");
      await mate.client.from("comments").delete().eq("id", second?.id);
      check("Nobody else can delete someone's reply (a group-mate, the friend's)", Boolean(second) && (await stillThere(second?.id)));
      const { data, error } = await friend.client.from("comments").delete().eq("id", second?.id).select("id");
      check("People can delete their own replies", Boolean(second) && !error && data?.length === 1 && !(await stillThere(second?.id)), replyWhy(error));
    }
    {
      const { data, error } = await sam.client.from("comments").delete().eq("id", matesReply?.id).select("id");
      check(
        "The person whose pick it is can delete any reply on it",
        Boolean(matesReply) && !error && data?.length === 1 && !(await stillThere(matesReply?.id)),
        replyWhy(error),
      );
    }
    {
      const hadReply = await stillThere(samsReply?.id);
      const { error } = await friend.client.from("comments").delete().eq("id", friendsComment.id);
      check(
        "Deleting a comment deletes its replies too (the friend's comment takes Sam's reply with it)",
        hadReply && !error && !(await stillThere(friendsComment.id)) && !(await stillThere(samsReply?.id)),
        replyWhy(error),
      );
    }
    {
      const hadReply = await stillThere(friendsReply?.id);
      const { error } = await sam.client.from("comments").delete().eq("id", samsComment.id);
      check(
        "...and so does deleting your own comment on your own pick (Sam's takes the friend's reply with it)",
        hadReply && !error && !(await stillThere(samsComment.id)) && !(await stillThere(friendsReply?.id)),
        replyWhy(error),
      );
    }
  } finally {
    await admin.from("picks").delete().in("id", [pick.id, otherPick.id]);
  }
}

async function mixReplies(seeing) {
  console.log("\nReplies to Midweek Mix comments");
  try {
    await mixRepliesChecks(seeing);
  } catch (error) {
    check("The Midweek Mix replies checks ran to the end", false, error.message);
  }
}

async function mixRepliesChecks({ sam, friend, groupMate: mate, stranger }) {
  const WEEK = 7 * DAY;
  const iso = (time) => new Date(time).toISOString();
  const text = (label) => `${TEST_PROMPT_PREFIX} ${runId} replies ${label}`;

  // A free Tuesday from 1996 to 2001, from a random one on (the likes checks
  // use 1990 to 1995).
  const { data: usedDates } = await admin.from("mix_prompts").select("opens_on");
  const used = new Set((usedDates ?? []).map((row) => row.opens_on));
  const freeTuesdays = Array.from({ length: 300 }, (_, week) => iso(Date.UTC(1996, 0, 2) + week * WEEK).slice(0, 10)).filter(
    (date) => !used.has(date),
  );
  freeTuesdays.splice(0, randomBytes(2).readUInt16BE() % (freeTuesdays.length - 20));
  const date = freeTuesdays.shift();
  const { data: prompt, error: promptError } = await admin
    .from("mix_prompts")
    .insert({ opens_on: date, prompt: text("prompt"), opens_at: iso(Date.parse(`${date}T00:00:00+10:00`)), closes_at: iso(serverNow() + DAY) })
    .select("id")
    .maybeSingle();
  if (prompt) createdPromptIds.push(prompt.id);
  if (promptError || !prompt) throw new Error(`Couldn't add a test prompt: ${replyWhy(promptError)}`);

  const answer = async (person) => {
    const trackId = `MixReplies${runId}${person.label}`;
    const { data, error } = await person.client
      .from("mix_answers")
      .insert({
        prompt_id: prompt.id,
        spotify_track_id: trackId,
        track_name: "Mix replies song",
        artist_name: "Mix replies artist",
        album_name: "Mix replies album",
        album_art_url: "https://i.scdn.co/image/mixreplies",
        spotify_url: `https://open.spotify.com/track/${trackId}`,
        preview_url: "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/mixreplies.m4a",
        album_colour: "#3a86ff",
        music: { v: 2, title: "Mix replies song", explicit: false },
      })
      .select("id")
      .maybeSingle();
    if (error || !data) throw new Error(`${person.label} couldn't answer a test prompt: ${replyWhy(error)}`);
    return data.id;
  };
  // Everyone answers, so the stranger is turned away only for not being
  // connected.
  const samsAnswer = await answer(sam);
  const friendsAnswer = await answer(friend);
  await answer(mate);
  await answer(stranger);

  const say = async (person, answerId, label, extra = {}) =>
    (await person.client.from("mix_comments").insert({ answer_id: answerId, body: text(label), ...extra })).error;
  const stored = async (label) =>
    (await admin.from("mix_comments").select("id, answer_id, user_id, parent_id").eq("body", text(label)).maybeSingle()).data;
  const stillThere = async (id) => Boolean(id) && Boolean((await admin.from("mix_comments").select("id").eq("id", id).maybeSingle()).data);
  const sees = async (client, id) => {
    const { data, error } = await client.from("mix_comments").select("id").eq("id", id);
    return !error && data.length === 1;
  };

  // --- Original comments to reply to -----------------------------------------------------
  await say(sam, samsAnswer, "Sam's comment");
  await say(friend, samsAnswer, "Friend's comment");
  const samsComment = await stored("Sam's comment");
  const friendsComment = await stored("Friend's comment");
  if (!samsComment || !friendsComment) throw new Error("Couldn't add the Midweek Mix comments to reply to.");

  // --- Replying ---------------------------------------------------------------------------
  for (const [who, person, label] of [
    ["A friend", friend, "Friend's reply to Sam"],
    ["A group-mate", mate, "Group-mate's reply to Sam"],
  ]) {
    const error = await say(person, samsAnswer, label, { parent_id: samsComment.id });
    const row = await stored(label);
    check(
      `${who} who has answered can reply to Sam's comment on Sam's answer, as themselves`,
      !error && row?.parent_id === samsComment.id && row?.user_id === person.id && row?.answer_id === samsAnswer,
      replyWhy(error),
    );
  }
  {
    const error = await say(sam, samsAnswer, "Sam's reply to friend", { parent_id: friendsComment.id });
    const row = await stored("Sam's reply to friend");
    check("Sam can reply to their friend's comment on their own answer", !error && row?.parent_id === friendsComment.id, replyWhy(error));
  }
  const friendsReply = await stored("Friend's reply to Sam");
  const matesReply = await stored("Group-mate's reply to Sam");
  const samsReply = await stored("Sam's reply to friend");
  {
    const error = await say(stranger, samsAnswer, "Stranger's reply", { parent_id: samsComment.id });
    check(
      "A stranger who has answered still can't reply to Sam's comment",
      replyRefused(error) && (await stored("Stranger's reply")) === null,
      replyWhy(error),
    );
  }
  {
    const { error } = await loggedOut
      .from("mix_comments")
      .insert({ answer_id: samsAnswer, body: text("Logged out"), parent_id: samsComment.id });
    check("Logged-out visitors can't reply", replyRefused(error) && (await stored("Logged out")) === null, replyWhy(error));
  }
  {
    const error = await say(mate, samsAnswer, "Group-mate's reply to friend", { parent_id: friendsComment.id });
    const row = await stored("Group-mate's reply to friend");
    check(
      "A group-mate can reply to a comment by someone they aren't connected to (Sam's friend's), as themselves",
      !error && row?.parent_id === friendsComment.id && row?.user_id === mate.id,
      replyWhy(error),
    );
  }
  {
    const error = await say(friend, samsAnswer, "Reply to a reply", { parent_id: samsReply?.id });
    check(
      "Nobody can reply to a reply (replies are one level deep)",
      Boolean(samsReply) && replyRefused(error) && (await stored("Reply to a reply")) === null,
      replyWhy(error),
    );
  }
  {
    const error = await say(friend, friendsAnswer, "Reply on another answer", { parent_id: samsComment.id });
    check(
      "A reply can only be on the same answer as the comment it answers",
      replyRefused(error) && (await stored("Reply on another answer")) === null,
      replyWhy(error),
    );
  }
  {
    const error = await say(friend, samsAnswer, "Reply as Sam", { parent_id: friendsComment.id, user_id: sam.id });
    check("Nobody can reply in someone else's name", replyRefused(error) && (await stored("Reply as Sam")) === null, replyWhy(error));
  }

  // --- Who sees which replies ---------------------------------------------------------------
  const allThere = Boolean(friendsReply && matesReply && samsReply);
  check(
    "Sam sees every reply on their answer",
    allThere && (await sees(sam.client, friendsReply.id)) && (await sees(sam.client, matesReply.id)) && (await sees(sam.client, samsReply.id)),
  );
  check(
    "Sam's friend sees every reply there too, the group-mate's included",
    allThere &&
      (await sees(friend.client, samsReply.id)) &&
      (await sees(friend.client, friendsReply.id)) &&
      (await sees(friend.client, matesReply.id)),
  );
  check(
    "...and so does the group-mate, Sam's reply to Sam's friend included",
    allThere && (await sees(mate.client, samsReply.id)) && (await sees(mate.client, friendsReply.id)) && (await sees(mate.client, matesReply.id)),
  );
  check(
    "A stranger sees none of the replies",
    allThere &&
      !(await sees(stranger.client, friendsReply.id)) &&
      !(await sees(stranger.client, matesReply.id)) &&
      !(await sees(stranger.client, samsReply.id)),
  );
  {
    const { data, error } = await loggedOut.from("mix_comments").select("id").eq("answer_id", samsAnswer);
    check("Logged-out visitors see no replies", allThere && (Boolean(error) || data.length === 0));
  }

  // --- Nothing can be deleted -------------------------------------------------------------------
  {
    await friend.client.from("mix_comments").delete().eq("id", friendsReply?.id);
    await sam.client.from("mix_comments").delete().eq("id", matesReply?.id);
    check(
      "Nobody can delete a reply: not the person who wrote it, nor the person whose answer it's on",
      allThere && (await stillThere(friendsReply.id)) && (await stillThere(matesReply.id)),
    );
    await sam.client.from("mix_comments").delete().eq("id", samsComment.id);
    await friend.client.from("mix_comments").delete().eq("id", friendsComment.id);
    check(
      "...and a comment with replies can't be deleted either, so its replies stay",
      allThere &&
        (await stillThere(samsComment.id)) &&
        (await stillThere(friendsComment.id)) &&
        (await stillThere(friendsReply.id)) &&
        (await stillThere(samsReply.id)),
    );
  }
}

// GIF comments (21 December 2026): comments and mix_comments gain gif_id,
// gif_title, gif_width and gif_height. Either all four are null (no GIF), or
// gif_id, gif_width and gif_height are set (gif_title may be null). A GIF
// comment is a comment: the same people see it, post it and delete it. The
// database refuses (23514) a comment with neither words nor a GIF, a gif_id
// that isn't ^[A-Za-z0-9]{1,64}$, a width or height outside 1–4000, a title
// over 200 characters, or a partly filled GIF; words keep their 500-character
// limit. Each GIF comment here is found by its own gif_id (letters and digits
// made from the run's ID), as a GIF-only comment's words are empty. Uses
// whoCanSeeWhat()'s Sam, friend, group-mate (connected to Sam, not to each
// other) and stranger.
const GIF_TITLE = "Dance Party GIF";
const gifIdFor = (label) => `G${runId}${label}`;
const gifColumns = (label, changes = {}) => ({
  gif_id: gifIdFor(label),
  gif_title: GIF_TITLE,
  gif_width: 480,
  gif_height: 270,
  ...changes,
});
const gifRefused = (error) => error?.code === "23514";

async function gifComments(seeing) {
  console.log("\nGIF comments on picks");
  try {
    await gifCommentsChecks(seeing);
  } catch (error) {
    check("The GIF comments on picks checks ran to the end", false, error.message);
  }
}

async function gifCommentsChecks({ sam, friend, groupMate: mate, stranger }) {
  // A revealed pick of Sam's of its own, so nothing else's counts change.
  const { data: picks, error: picksError } = await admin
    .from("picks")
    .insert({ ...testPick(new Date(serverNow() - 29 * DAY)), user_id: sam.id })
    .select("id");
  if (picksError || !picks?.[0]) throw new Error(`Couldn't add Sam's pick for the GIF comments: ${replyWhy(picksError)}`);
  const pick = picks[0];

  try {
    // Writing as a person (never asking for the row back), and reading what's
    // really stored with the secret key (null if it isn't there).
    const say = async (client, row) => (await client.from("comments").insert({ pick_id: pick.id, ...row })).error;
    const stored = async (label) =>
      (
        await admin
          .from("comments")
          .select("id, pick_id, user_id, parent_id, body, gif_id, gif_title, gif_width, gif_height")
          .eq("gif_id", gifIdFor(label))
          .maybeSingle()
      ).data;
    const stillThere = async (id) => Boolean(id) && Boolean((await admin.from("comments").select("id").eq("id", id).maybeSingle()).data);
    const sees = async (client, id) => {
      const { data, error } = await client.from("comments").select("id, gif_id, gif_title, gif_width, gif_height").eq("id", id);
      return !error && data.length === 1 && data[0].gif_id !== null;
    };

    // --- Posting ---------------------------------------------------------------------------
    {
      const error = await say(friend.client, { body: "", ...gifColumns("FriendOnly") });
      const row = await stored("FriendOnly");
      check(
        "A friend can post a GIF-only comment (empty words) on Sam's revealed pick, as themselves, with the GIF's ID, title, width and height",
        !error && row?.user_id === friend.id && row?.body === "" && row?.gif_title === GIF_TITLE && row?.gif_width === 480 && row?.gif_height === 270,
        replyWhy(error),
      );
    }
    {
      const error = await say(mate.client, { body: "This slaps", ...gifColumns("MateWords") });
      const row = await stored("MateWords");
      check(
        "A group-mate can post a GIF comment with words on Sam's revealed pick",
        !error && row?.user_id === mate.id && row?.body === "This slaps" && row?.gif_id === gifIdFor("MateWords"),
        replyWhy(error),
      );
    }
    {
      const error = await say(friend.client, { body: "", ...gifColumns("NoTitle", { gif_title: null }) });
      const row = await stored("NoTitle");
      check("A GIF may have no title", !error && Boolean(row) && row.gif_title === null, replyWhy(error));
    }
    {
      const error = await say(friend.client, { body: "", ...gifColumns("Edges", { gif_title: "t".repeat(200), gif_width: 4000, gif_height: 1 }) });
      const row = await stored("Edges");
      check(
        "A GIF of 4000 by 1 pixels with a 200-character title is accepted",
        !error && row?.gif_width === 4000 && row?.gif_height === 1 && row?.gif_title?.length === 200,
        replyWhy(error),
      );
    }
    {
      const error = await say(stranger.client, { body: "", ...gifColumns("Stranger") });
      check("A stranger can't post a GIF comment on Sam's pick", replyRefused(error) && (await stored("Stranger")) === null, replyWhy(error));
    }
    {
      const error = await say(loggedOut, { body: "", ...gifColumns("LoggedOut") });
      check("Logged-out visitors can't post a GIF comment", replyRefused(error) && (await stored("LoggedOut")) === null, replyWhy(error));
    }
    {
      const error = await say(friend.client, { body: "", user_id: sam.id, ...gifColumns("AsSam") });
      check("Nobody can post a GIF comment in someone else's name", replyRefused(error) && (await stored("AsSam")) === null, replyWhy(error));
    }

    // --- What the database refuses --------------------------------------------------------------
    {
      const blank = await say(friend.client, { body: "" });
      const spaces = await say(friend.client, { body: "  \n\t " });
      const { count } = await admin
        .from("comments")
        .select("id", { count: "exact", head: true })
        .eq("pick_id", pick.id)
        .eq("user_id", friend.id)
        .is("gif_id", null);
      check(
        "A comment with neither words nor a GIF is refused (23514), words of only spaces included",
        gifRefused(blank) && gifRefused(spaces) && count === 0,
        `${replyWhy(blank)}; ${replyWhy(spaces)}; ${count} saved`,
      );
    }
    {
      const answered = [];
      for (const bad of ["abc-def", "https://evil.example/cat.gif", "../secret", "abc_def", "has space", "", "A".repeat(65)]) {
        const error = await say(friend.client, { body: "Bad ID", gif_id: bad, gif_title: GIF_TITLE, gif_width: 200, gif_height: 200 });
        const { data } = await admin.from("comments").select("id").eq("pick_id", pick.id).eq("gif_id", bad);
        if (!gifRefused(error) || (data ?? []).length > 0) answered.push(`${JSON.stringify(bad)}: ${replyWhy(error)}`);
      }
      check("A GIF ID that isn't only letters and digits (1 to 64 of them) is refused (23514)", answered.length === 0, answered.join("; "));
    }
    {
      const answered = [];
      for (const [label, size] of [
        ["Width0", { gif_width: 0 }],
        ["Width4001", { gif_width: 4001 }],
        ["Height0", { gif_height: 0 }],
        ["Height4001", { gif_height: 4001 }],
        ["WidthMinus", { gif_width: -10 }],
      ]) {
        const error = await say(friend.client, { body: "", ...gifColumns(label, size) });
        if (!gifRefused(error) || (await stored(label)) !== null) answered.push(`${label}: ${replyWhy(error)}`);
      }
      check("A GIF's width or height outside 1–4000 is refused (23514)", answered.length === 0, answered.join("; "));
    }
    {
      const error = await say(friend.client, { body: "", ...gifColumns("LongTitle", { gif_title: "t".repeat(201) }) });
      check("A GIF title over 200 characters is refused (23514)", gifRefused(error) && (await stored("LongTitle")) === null, replyWhy(error));
    }
    {
      const answered = [];
      const partly = [
        ["only an ID", { body: "", gif_id: gifIdFor("OnlyId") }],
        ["an ID and a width", { body: "Words", gif_id: gifIdFor("IdWidth"), gif_width: 200 }],
        ["an ID and a height", { body: "Words", gif_id: gifIdFor("IdHeight"), gif_height: 200 }],
        ["a size without an ID", { body: "Words", gif_width: 200, gif_height: 200 }],
        ["only a title", { body: "Words", gif_title: GIF_TITLE }],
      ];
      for (const [what, row] of partly) {
        const error = await say(friend.client, row);
        if (!gifRefused(error)) answered.push(`${what}: ${replyWhy(error)}`);
      }
      const { count } = await admin
        .from("comments")
        .select("id", { count: "exact", head: true })
        .eq("pick_id", pick.id)
        .eq("body", "Words");
      check("A partly filled GIF is refused (23514)", answered.length === 0 && count === 0, `${answered.join("; ")}; ${count} saved`);
    }
    {
      const error = await say(friend.client, { body: "x".repeat(501), ...gifColumns("LongWords") });
      check("Words over 500 characters are refused (23514), with a GIF too", gifRefused(error) && (await stored("LongWords")) === null, replyWhy(error));
    }

    // --- Who sees GIF comments -------------------------------------------------------------------
    const friendsGif = await stored("FriendOnly");
    const matesGif = await stored("MateWords");
    const bothThere = Boolean(friendsGif && matesGif);
    check(
      "Sam sees both GIF comments on their pick, GIF and all",
      bothThere && (await sees(sam.client, friendsGif.id)) && (await sees(sam.client, matesGif.id)),
    );
    check(
      "Sam's friend sees both too, the group-mate's included (they aren't connected)",
      bothThere && (await sees(friend.client, friendsGif.id)) && (await sees(friend.client, matesGif.id)),
    );
    check(
      "...and so does the group-mate, the friend's included",
      bothThere && (await sees(mate.client, matesGif.id)) && (await sees(mate.client, friendsGif.id)),
    );
    check(
      "A stranger sees neither GIF comment",
      bothThere && !(await sees(stranger.client, friendsGif.id)) && !(await sees(stranger.client, matesGif.id)),
    );
    {
      const { data, error } = await loggedOut.from("comments").select("id").eq("pick_id", pick.id);
      check("Logged-out visitors see no GIF comments", bothThere && (Boolean(error) || data.length === 0));
    }

    // --- GIF replies -------------------------------------------------------------------------------
    {
      const error = await say(sam.client, { body: "", parent_id: friendsGif?.id, ...gifColumns("SamReply") });
      const row = await stored("SamReply");
      check(
        "Sam can reply to their friend's GIF comment with a GIF-only reply",
        Boolean(friendsGif) && !error && row?.parent_id === friendsGif.id && row?.body === "" && row?.user_id === sam.id,
        replyWhy(error),
      );
    }
    {
      const error = await say(stranger.client, { body: "", parent_id: friendsGif?.id, ...gifColumns("StrangerReply") });
      check("A stranger can't reply with a GIF", replyRefused(error) && (await stored("StrangerReply")) === null, replyWhy(error));
    }
    {
      const error = await say(mate.client, { body: "", parent_id: friendsGif?.id, ...gifColumns("MateReply") });
      const row = await stored("MateReply");
      check(
        "A group-mate can reply with a GIF to a comment by someone they aren't connected to (Sam's friend's)",
        Boolean(friendsGif) && !error && row?.parent_id === friendsGif.id && row?.user_id === mate.id,
        replyWhy(error),
      );
    }
    {
      const reply = await stored("SamReply");
      check(
        "A GIF reply is seen by everyone who can see the pick (the friend and the group-mate), and not by a stranger",
        Boolean(reply) && (await sees(friend.client, reply.id)) && (await sees(mate.client, reply.id)) && !(await sees(stranger.client, reply.id)),
      );
    }

    // --- Deleting ----------------------------------------------------------------------------------
    {
      await mate.client.from("comments").delete().eq("id", friendsGif?.id);
      check("Nobody else can delete someone's GIF comment (the group-mate, the friend's)", bothThere && (await stillThere(friendsGif.id)));
    }
    {
      const noTitle = await stored("NoTitle");
      const { data, error } = await friend.client.from("comments").delete().eq("id", noTitle?.id).select("id");
      check(
        "People can delete their own GIF comments",
        Boolean(noTitle) && !error && data?.length === 1 && !(await stillThere(noTitle?.id)),
        replyWhy(error),
      );
    }
    {
      const { data, error } = await sam.client.from("comments").delete().eq("id", matesGif?.id).select("id");
      check(
        "The person whose pick it is can delete any GIF comment on it",
        bothThere && !error && data?.length === 1 && !(await stillThere(matesGif.id)),
        replyWhy(error),
      );
    }
    {
      const reply = await stored("SamReply");
      const { error } = await friend.client.from("comments").delete().eq("id", friendsGif?.id);
      check(
        "Deleting a GIF comment deletes its GIF replies too",
        Boolean(reply) && !error && !(await stillThere(friendsGif?.id)) && !(await stillThere(reply?.id)),
        replyWhy(error),
      );
    }
  } finally {
    await admin.from("picks").delete().eq("id", pick.id);
  }
}

async function mixGifComments(seeing) {
  console.log("\nGIF comments in the Midweek Mix");
  try {
    await mixGifCommentsChecks(seeing);
  } catch (error) {
    check("The Midweek Mix GIF comments checks ran to the end", false, error.message);
  }
}

// A test prompt, open now, filed under a free Tuesday from `fromYear` (for 6
// years) so it's never anyone's current mix, and an answer function for it.
async function gifTestPrompt(label, fromYear) {
  const WEEK = 7 * DAY;
  const iso = (time) => new Date(time).toISOString();
  const { data: usedDates } = await admin.from("mix_prompts").select("opens_on");
  const used = new Set((usedDates ?? []).map((row) => row.opens_on));
  const first = Date.UTC(fromYear, 0, 1);
  const firstTuesday = first + ((2 - new Date(first).getUTCDay() + 7) % 7) * DAY;
  const freeTuesdays = Array.from({ length: 300 }, (_, week) => iso(firstTuesday + week * WEEK).slice(0, 10)).filter((date) => !used.has(date));
  freeTuesdays.splice(0, randomBytes(2).readUInt16BE() % (freeTuesdays.length - 20));
  const date = freeTuesdays.shift();
  const { data: prompt, error: promptError } = await admin
    .from("mix_prompts")
    .insert({
      opens_on: date,
      prompt: `${TEST_PROMPT_PREFIX} ${runId} ${label}`,
      opens_at: iso(Date.parse(`${date}T00:00:00+10:00`)),
      closes_at: iso(serverNow() + DAY),
    })
    .select("id")
    .maybeSingle();
  if (prompt) createdPromptIds.push(prompt.id);
  if (promptError || !prompt) throw new Error(`Couldn't add a test prompt: ${replyWhy(promptError)}`);

  // As the person (client), or with the secret key in their name (no client).
  const answer = async (person, { asServer = false } = {}) => {
    const trackId = `${label}${runId}${person.label}`;
    const row = {
      prompt_id: prompt.id,
      spotify_track_id: trackId,
      track_name: "GIF comments song",
      artist_name: "GIF comments artist",
      album_name: "GIF comments album",
      album_art_url: "https://i.scdn.co/image/gifcomments",
      spotify_url: `https://open.spotify.com/track/${trackId}`,
      preview_url: "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/gifcomments.m4a",
      album_colour: "#3a86ff",
      music: { v: 2, title: "GIF comments song", explicit: false },
    };
    const { data, error } = asServer
      ? await admin.from("mix_answers").insert({ ...row, user_id: person.id }).select("id").maybeSingle()
      : await person.client.from("mix_answers").insert(row).select("id").maybeSingle();
    if (error || !data) throw new Error(`${person.label} couldn't answer a test prompt: ${replyWhy(error)}`);
    return data.id;
  };
  return { prompt, answer };
}

async function mixGifCommentsChecks({ sam, friend, groupMate: mate, stranger }) {
  const { answer } = await gifTestPrompt("MixGif", 2002);
  // Everyone answers, so the stranger is turned away only for not being
  // connected.
  const samsAnswer = await answer(sam);
  await answer(friend);
  await answer(mate);
  await answer(stranger);

  const say = async (client, row) => (await client.from("mix_comments").insert({ answer_id: samsAnswer, ...row })).error;
  const stored = async (label) =>
    (
      await admin
        .from("mix_comments")
        .select("id, answer_id, user_id, parent_id, body, gif_id, gif_title, gif_width, gif_height")
        .eq("gif_id", gifIdFor(label))
        .maybeSingle()
    ).data;
  const stillThere = async (id) => Boolean(id) && Boolean((await admin.from("mix_comments").select("id").eq("id", id).maybeSingle()).data);
  const sees = async (client, id) => {
    const { data, error } = await client.from("mix_comments").select("id, gif_id, gif_title, gif_width, gif_height").eq("id", id);
    return !error && data.length === 1 && data[0].gif_id !== null;
  };

  // --- Posting ---------------------------------------------------------------------------------
  {
    const error = await say(friend.client, { body: "", ...gifColumns("MixFriendOnly") });
    const row = await stored("MixFriendOnly");
    check(
      "A friend who has answered can post a GIF-only comment on Sam's answer, as themselves, with the GIF's details",
      !error && row?.user_id === friend.id && row?.body === "" && row?.gif_title === GIF_TITLE && row?.gif_width === 480 && row?.gif_height === 270,
      replyWhy(error),
    );
  }
  {
    const error = await say(mate.client, { body: "iconic", ...gifColumns("MixMateWords", { gif_title: null }) });
    const row = await stored("MixMateWords");
    check(
      "A group-mate who has answered can post a GIF comment with words (and no title) on Sam's answer",
      !error && row?.user_id === mate.id && row?.body === "iconic" && row?.gif_title === null,
      replyWhy(error),
    );
  }
  {
    const error = await say(stranger.client, { body: "", ...gifColumns("MixStranger") });
    check(
      "A stranger who has answered still can't post a GIF comment on Sam's answer",
      replyRefused(error) && (await stored("MixStranger")) === null,
      replyWhy(error),
    );
  }
  {
    const error = await say(loggedOut, { body: "", ...gifColumns("MixLoggedOut") });
    check("Logged-out visitors can't post a GIF comment on an answer", replyRefused(error) && (await stored("MixLoggedOut")) === null, replyWhy(error));
  }

  // --- What the database refuses ----------------------------------------------------------------
  {
    const answered = [];
    const blank = await say(friend.client, { body: "" });
    if (!gifRefused(blank)) answered.push(`no words and no GIF: ${replyWhy(blank)}`);
    const spaces = await say(friend.client, { body: "   " });
    if (!gifRefused(spaces)) answered.push(`only spaces and no GIF: ${replyWhy(spaces)}`);
    const badId = await say(friend.client, { body: "", gif_id: "https://evil.example/cat.gif", gif_width: 200, gif_height: 200 });
    if (!gifRefused(badId)) answered.push(`an address as the ID: ${replyWhy(badId)}`);
    for (const [label, changes] of [
      ["MixWidth0", { gif_width: 0 }],
      ["MixHeight4001", { gif_height: 4001 }],
      ["MixLongTitle", { gif_title: "t".repeat(201) }],
    ]) {
      const error = await say(friend.client, { body: "", ...gifColumns(label, changes) });
      if (!gifRefused(error) || (await stored(label)) !== null) answered.push(`${label}: ${replyWhy(error)}`);
    }
    const partly = await say(friend.client, { body: "", gif_id: gifIdFor("MixOnlyId") });
    if (!gifRefused(partly) || (await stored("MixOnlyId")) !== null) answered.push(`a partly filled GIF: ${replyWhy(partly)}`);
    const longWords = await say(friend.client, { body: "x".repeat(501), ...gifColumns("MixLongWords") });
    if (!gifRefused(longWords)) answered.push(`501 characters with a GIF: ${replyWhy(longWords)}`);
    check(
      "Midweek Mix comments refuse (23514) neither words nor a GIF, a bad GIF ID, an out-of-range size, an over-long title, a partly filled GIF and over-long words",
      answered.length === 0,
      answered.join("; "),
    );
  }

  // --- Who sees GIF comments ---------------------------------------------------------------------
  const friendsGif = await stored("MixFriendOnly");
  const matesGif = await stored("MixMateWords");
  const bothThere = Boolean(friendsGif && matesGif);
  check("Sam sees both GIF comments on their answer", bothThere && (await sees(sam.client, friendsGif.id)) && (await sees(sam.client, matesGif.id)));
  check(
    "Sam's friend sees both too, the group-mate's included",
    bothThere && (await sees(friend.client, friendsGif.id)) && (await sees(friend.client, matesGif.id)),
  );
  check(
    "...and so does the group-mate, the friend's included",
    bothThere && (await sees(mate.client, matesGif.id)) && (await sees(mate.client, friendsGif.id)),
  );
  check("A stranger sees neither GIF comment", bothThere && !(await sees(stranger.client, friendsGif.id)) && !(await sees(stranger.client, matesGif.id)));
  {
    const { data, error } = await loggedOut.from("mix_comments").select("id").eq("answer_id", samsAnswer);
    check("Logged-out visitors see no GIF comments on answers", bothThere && (Boolean(error) || data.length === 0));
  }

  // --- GIF replies ---------------------------------------------------------------------------------
  {
    const error = await say(sam.client, { body: "", parent_id: friendsGif?.id, ...gifColumns("MixSamReply") });
    const row = await stored("MixSamReply");
    check(
      "Sam can reply to their friend's GIF comment with a GIF-only reply",
      Boolean(friendsGif) && !error && row?.parent_id === friendsGif.id && row?.body === "",
      replyWhy(error),
    );
  }
  {
    const error = await say(stranger.client, { body: "", parent_id: friendsGif?.id, ...gifColumns("MixStrangerReply") });
    check("A stranger can't reply with a GIF on an answer", replyRefused(error) && (await stored("MixStrangerReply")) === null, replyWhy(error));
  }

  // --- Nothing can be deleted -------------------------------------------------------------------------
  {
    await friend.client.from("mix_comments").delete().eq("id", friendsGif?.id);
    await sam.client.from("mix_comments").delete().eq("id", matesGif?.id);
    check(
      "Nobody can delete a Midweek Mix GIF comment: not the person who wrote it, nor the person whose answer it's on",
      bothThere && (await stillThere(friendsGif.id)) && (await stillThere(matesGif.id)),
    );
  }
}

// The admin centre's GIF comments count: admin_gif_comment_counts(p_from,
// p_to) gives one row per Brisbane day (day, gif_comments), Feed and Midweek
// Mix GIF comments and replies together, p_from null meaning from the first
// GIF comment; admin_gif_comment_total() gives the all-time count. Both refuse
// (42501) anyone who isn't an admin, and give counts only. The figures are GIF
// comments written with the secret key, dated in March of a year from 1900 to
// 1949 picked from the run's ID (so nobody else's are on those days). The
// Midweek Mix ones are left out on the live database.
async function gifCommentCounts(seeing, figures) {
  console.log("\nThe admin centre: GIF comments");
  try {
    await gifCommentCountsChecks(seeing, figures);
  } catch (error) {
    check("The GIF comments count checks ran to the end", false, error.message);
  }
}

async function gifCommentCountsChecks({ sam, friend, groupMate: mate, stranger }, { boss }) {
  const COUNTS = "admin_gif_comment_counts";
  const TOTAL = "admin_gif_comment_total";
  const Y = oldYear(1900, 50);
  const day = (n) => `${Y}-03-0${n}`;

  // --- Refused for everyone but admins ------------------------------------------------------
  const refusedCallers = [
    ["a stranger", stranger.client],
    ["an admin's friend", friend.client],
    ["an admin's group-mate", mate.client],
    ["a logged-in non-admin", sam.client],
    ["a logged-out visitor", loggedOut],
  ];
  for (const [name, args] of [
    [COUNTS, { p_from: day(1), p_to: day(4) }],
    [TOTAL, undefined],
  ]) {
    const answered = [];
    for (const [who, client] of refusedCallers) {
      const { data, error } = args === undefined ? await client.rpc(name) : await client.rpc(name, args);
      if (error?.code !== "42501") answered.push(`${who}: ${error ? error.code : `answered ${JSON.stringify(data)?.length ?? 0} characters`}`);
    }
    check(`${name}() is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors`, answered.length === 0, answered.join("; "));
    const { error } = args === undefined ? await boss.client.rpc(name) : await boss.client.rpc(name, args);
    check(`...and ${name}() answers for an admin`, !error, error ? `${error.code} ${error.message}` : undefined);
  }

  // --- Setting up the figures ---------------------------------------------------------------
  // Brisbane is UTC+10 all year: 13:59 UTC is 23:59 there, and 14:00 UTC is midnight.
  const gif = (label) => gifColumns(`Count${label}`);
  const { data: picks, error: picksError } = await admin
    .from("picks")
    .insert({ ...testPick(new Date(Date.UTC(Y, 1, 24, 3))), user_id: sam.id })
    .select("id");
  if (picksError || !picks?.[0]) throw new Error(`Couldn't add Sam's pick for the GIF counts: ${replyWhy(picksError)}`);
  const pickId = picks[0].id;
  try {
    const setUp = [];
    const note = (label, { error }) => {
      if (error) setUp.push(`${label}: ${error.message}`);
    };
    const { data: first, error: firstError } = await admin
      .from("comments")
      .insert({ pick_id: pickId, user_id: friend.id, body: "", ...gif("A"), created_at: `${day(1)}T00:00:00.000Z` })
      .select("id")
      .maybeSingle();
    note("the first GIF comment", { error: firstError });
    note(
      "the other comments",
      await admin.from("comments").insert([
        // 23:59 on 2 March, with words.
        { pick_id: pickId, user_id: mate.id, body: "So good", ...gif("B"), created_at: `${day(2)}T13:59:00.000Z` },
        // Midnight, so 3 March.
        { pick_id: pickId, user_id: friend.id, body: "", ...gif("C"), created_at: `${day(2)}T14:00:00.000Z` },
        // Words only, on 2 March: not counted.
        { pick_id: pickId, user_id: friend.id, body: "Just words", created_at: `${day(2)}T05:00:00.000Z` },
      ]),
    );
    // A GIF reply on 3 March.
    note(
      "the GIF reply",
      await admin
        .from("comments")
        .insert({ pick_id: pickId, user_id: sam.id, body: "", parent_id: first?.id, ...gif("D"), created_at: `${day(3)}T02:00:00.000Z` }),
    );
    if (!IS_LIVE) {
      const { answer } = await gifTestPrompt("GifCount", 2008);
      const samsAnswer = await answer(sam, { asServer: true });
      const { data: mixFirst, error: mixError } = await admin
        .from("mix_comments")
        .insert({ answer_id: samsAnswer, user_id: friend.id, body: "", ...gif("E"), created_at: `${day(3)}T03:00:00.000Z` })
        .select("id")
        .maybeSingle();
      note("the Midweek Mix GIF comment", { error: mixError });
      note(
        "the Midweek Mix reply and words-only comment",
        await admin.from("mix_comments").insert([
          // A GIF reply on 4 March.
          { answer_id: samsAnswer, user_id: sam.id, body: "", parent_id: mixFirst?.id, ...gif("F"), created_at: `${day(4)}T01:00:00.000Z` },
          // Words only: not counted.
          { answer_id: samsAnswer, user_id: mate.id, body: "words", created_at: `${day(4)}T02:00:00.000Z` },
        ]),
      );
    }
    check("(Setting up the GIF comments with the secret key worked)", setUp.length === 0, setUp.join("; "));

    const answer = async (name, args) => {
      const { data, error } = args === undefined ? await boss.client.rpc(name) : await boss.client.rpc(name, args);
      return error ? { error: error.code, message: error.message } : data;
    };
    const expected = IS_LIVE
      ? [
          { day: day(1), gif_comments: 1 },
          { day: day(2), gif_comments: 1 },
          { day: day(3), gif_comments: 2 },
          { day: day(4), gif_comments: 0 },
        ]
      : [
          { day: day(1), gif_comments: 1 },
          { day: day(2), gif_comments: 1 },
          { day: day(3), gif_comments: 3 },
          { day: day(4), gif_comments: 1 },
        ];

    // --- admin_gif_comment_counts ----------------------------------------------------------------
    {
      const rows = await answer(COUNTS, { p_from: day(1), p_to: day(4) });
      check(
        `${COUNTS}() gives every Brisbane day in order with its GIF comments and replies, Feed and Midweek Mix together, zeros included, and words-only comments left out`,
        isDeepStrictEqual(rows, expected),
        JSON.stringify(rows),
      );
    }
    {
      const rows = await answer(COUNTS, { p_from: day(2), p_to: day(2) });
      check(
        "...counting 23:59 in Brisbane on that day (and midnight on the next), for a one-day range",
        isDeepStrictEqual(rows, [{ day: day(2), gif_comments: 1 }]),
        JSON.stringify(rows),
      );
    }
    {
      // Nobody else has GIF comments before this run's March.
      const rows = await answer(COUNTS, { p_from: null, p_to: day(4) });
      check("...with no start date, it starts from the first GIF comment's day", isDeepStrictEqual(rows, expected), JSON.stringify(rows));
    }
    {
      const rows = await answer(COUNTS, { p_from: day(1), p_to: day(1) });
      check(
        "...and gives counts only, never which GIFs, what was said or by whom",
        Array.isArray(rows) && rows.length === 1 && Object.keys(rows[0]).sort().join() === "day,gif_comments",
        JSON.stringify(rows),
      );
    }

    // --- admin_gif_comment_total -------------------------------------------------------------------
    {
      const data = await answer(TOTAL);
      const row = Array.isArray(data) && data.length === 1 ? data[0] : null;
      const feed = await admin.from("comments").select("id", { count: "exact", head: true }).not("gif_id", "is", null);
      const mix = await admin.from("mix_comments").select("id", { count: "exact", head: true }).not("gif_id", "is", null);
      const all = feed.error || mix.error ? null : feed.count + mix.count;
      check(
        `${TOTAL}() gives one row: every GIF comment and reply, Feed and Midweek Mix together, all time, as a count only`,
        Boolean(row) && Object.keys(row).join() === "gif_comments" && all !== null && row.gif_comments === all && all >= (IS_LIVE ? 4 : 6),
        JSON.stringify({ data, all }),
      );
    }
  } finally {
    await admin.from("picks").delete().eq("id", pickId);
  }
}

// The admin centre's churn card: admin_churn(p_reveal_at) gives one row of
// counts as of a revealed week R0 (R1, R2 and R3 being the reveals 7, 14 and
// 21 days earlier), counting only people with a pick at or before R0:
// active (picked at R0 or R1), at risk (missed R0 and R1, picked at R2),
// churned (missed R0, R1 and R2), came back (picked at R0, missed R1 to R3,
// with a pick before R3) and watchers (churned, with an activity_days row on
// one of the 21 Brisbane days ending on R0's date). Picks after R0 never
// count, an upcoming reveal is refused, and so is anyone who isn't an admin
// (42501). The accounts are made with the secret key and never log in; their
// picks and visits are filled in with the secret key in July of a year chosen
// from this run's id (1990 to 2019, when Brisbane was on UTC+10). The counts
// cover everyone, so each is checked as the change from what the function
// gave before this run's picks were added.
async function adminChurn(seeing, figures) {
  console.log("\nThe admin centre: churn");
  try {
    await adminChurnChecks(seeing, figures);
  } catch (error) {
    check("The churn checks ran to the end", false, error.message);
  }
}

async function adminChurnChecks({ sam, friend, groupMate: mate, stranger }, { boss }) {
  const NAME = "admin_churn";
  const WEEK = 7 * DAY;
  const COLUMNS = ["active", "at_risk", "came_back", "churned", "ever_picked", "watchers"];
  const iso = (time) => new Date(time).toISOString();
  // A Brisbane calendar date (UTC+10), e.g. "2001-07-15".
  const brisbaneDay = (time) => new Date(time + 10 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const Y = oldYear(1990, 30);
  // R0: the first Sunday from 15 July, at 1pm in Brisbane (03:00 UTC).
  let r0 = Date.UTC(Y, 6, 15, 3);
  while (new Date(r0).getUTCDay() !== 0) r0 += DAY;
  const R = (weeksBefore) => r0 - weeksBefore * WEEK;
  // Turned away because the function doesn't exist, rather than by it.
  const NOT_THERE = ["PGRST202", "42883"];

  // --- Refused for everyone but admins ------------------------------------------------------
  {
    const answered = [];
    for (const [who, client] of [
      ["a stranger", stranger.client],
      ["an admin's friend", friend.client],
      ["an admin's group-mate", mate.client],
      ["a logged-in non-admin", sam.client],
      ["a logged-out visitor", loggedOut],
    ]) {
      const { data, error } = await client.rpc(NAME, { p_reveal_at: iso(r0) });
      if (error?.code !== "42501") answered.push(`${who}: ${error ? error.code : `answered ${JSON.stringify(data)?.length ?? 0} characters`}`);
    }
    check(
      `${NAME}() is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors`,
      answered.length === 0,
      answered.join("; "),
    );
    const { error } = await boss.client.rpc(NAME, { p_reveal_at: iso(r0) });
    check(`...and ${NAME}() answers for an admin`, !error, error ? `${error.code} ${error.message}` : undefined);
  }

  // --- An upcoming reveal is refused --------------------------------------------------------
  {
    const { next } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);
    const refusedFor = [];
    for (const [what, time] of [
      ["the upcoming reveal", next],
      ["a minute from now", serverNow() + 60_000],
    ]) {
      const { data, error } = await boss.client.rpc(NAME, { p_reveal_at: iso(time) });
      const nothing = data === null || data === undefined || (Array.isArray(data) && data.length === 0);
      // Refused by the function itself: not because it doesn't exist, and not the non-admin refusal.
      const refused = Boolean(error) && !NOT_THERE.includes(error.code) && error.code !== "42501";
      if (!(refused && nothing)) refusedFor.push(`${what}: ${error ? `${error.code} ${error.message}, with ${JSON.stringify(data)}` : `answered ${JSON.stringify(data)}`}`);
    }
    check(`${NAME}() refuses a reveal that hasn't happened yet (an error, and no counts), even for an admin`, refusedFor.length === 0, refusedFor.join("; "));
  }

  // --- No picks yet --------------------------------------------------------------------------
  {
    // Nobody has a pick this far back.
    const { data, error } = await boss.client.rpc(NAME, { p_reveal_at: "1001-07-07T03:00:00.000Z" });
    check(
      `${NAME}() gives one row of zeros as of a week before anyone picked`,
      !error &&
        isDeepStrictEqual(data, [{ ever_picked: 0, active: 0, at_risk: 0, churned: 0, came_back: 0, watchers: 0 }]),
      error ? `${error.code} ${error.message}` : JSON.stringify(data),
    );
  }

  // --- Setting up the figures ---------------------------------------------------------------
  const counts = async (revealAt) => {
    const { data, error } = await boss.client.rpc(NAME, { p_reveal_at: iso(revealAt) });
    if (error) return { error: `${error.code} ${error.message}` };
    return data;
  };
  const before = { r0: await counts(R(0)), r1: await counts(R(1)) };
  const onlyRow = (data) => (Array.isArray(data) && data.length === 1 ? data[0] : null);
  const change = (after, earlier) => {
    const [now, then] = [onlyRow(after), onlyRow(earlier)];
    if (!now || !then) return { after, before: earlier };
    return Object.fromEntries(COLUMNS.map((column) => [column, now[column] - then[column]]));
  };

  const people = {};
  for (const label of ["Ada", "Bo", "Cy", "Di", "Ed", "Fi", "Gus", "Hal", "Ivy", "Jo", "Ken"]) {
    people[label] = await createTestPerson(`Churn${label}`, { logIn: false });
  }
  const ids = Object.values(people).map((person) => person.id);
  const after = R(-1); // the reveal a week after R0
  const picks = [
    // Active: first pick at R0 (and not "came back", with nothing before R3).
    ["Ada", R(0)],
    // Active: picked at R1 (and came back as of R1, with a pick at R5).
    ["Bo", R(1)],
    ["Bo", R(5)],
    // At risk: first pick at R2.
    ["Cy", R(2)],
    // Churned: last picked at R3, and a pick after R0 that doesn't count.
    ["Di", R(3)],
    ["Di", after],
    // Churned: last picked at R4.
    ["Ed", R(4)],
    ["Fi", R(4)],
    // Came back: picked at R0 after missing R1, R2 and R3, with a pick at R5.
    ["Gus", R(0)],
    ["Gus", R(5)],
    // Active but not "came back": picked at R0 after missing only R1 and R2.
    ["Hal", R(0)],
    ["Hal", R(3)],
    // At risk.
    ["Ivy", R(2)],
    // Only picks after R0 (a week after, and an hour after): never counted.
    ["Jo", after],
    ["Jo", r0 + 60 * 60 * 1000],
  ].map(([label, revealAt]) => ({ ...testPick(new Date(revealAt)), user_id: people[label].id }));
  const visit = (label, day) => ({ user_id: people[label].id, day, visits: 1, last_seen_at: `${day}T02:00:00.000Z` });
  const visits = [
    // Churned, visiting on R0's Brisbane date: a watcher.
    visit("Di", brisbaneDay(R(0))),
    // Churned, visiting on the first day of the window (the day after R3's date): a watcher.
    visit("Ed", brisbaneDay(R(3) + DAY)),
    // Churned, visiting on R3's date and the day after R0's: both outside the window.
    visit("Fi", brisbaneDay(R(3))),
    visit("Fi", brisbaneDay(R(0) + DAY)),
    // Active and at risk people visiting: never watchers.
    visit("Ada", brisbaneDay(R(0))),
    visit("Ivy", brisbaneDay(R(1))),
    // Never picked, visiting: in none of the counts.
    visit("Ken", brisbaneDay(R(1))),
  ];
  try {
    const { error: picksError } = await admin.from("picks").insert(picks);
    const { error: visitsError } = await admin.from("activity_days").insert(visits);
    check(
      "(Setting up the churn picks and visits with the secret key worked)",
      !picksError && !visitsError,
      [picksError?.message, visitsError?.message].filter(Boolean).join("; "),
    );

    {
      const data = await counts(R(0));
      check(
        `${NAME}() gives exactly one row, with counts only (never names, IDs or songs)`,
        Array.isArray(data) && data.length === 1 && isDeepStrictEqual(Object.keys(data[0]).sort(), COLUMNS),
        JSON.stringify(data),
      );
      const found = change(data, before.r0);
      check(
        `${NAME}() as of a revealed week counts who has ever picked, and who is active, at risk, churned, came back and still visits`,
        isDeepStrictEqual(found, { ever_picked: 9, active: 4, at_risk: 2, churned: 3, came_back: 1, watchers: 2 }),
        JSON.stringify(found),
      );
      check(
        "...leaving out people whose only picks are after that reveal, and people who never picked",
        onlyRow(data) !== null && found.ever_picked === 9,
        JSON.stringify(found),
      );
      check(
        "...a first pick 2 reveals back is at risk, not churned; a first pick at the reveal is active, not came back",
        found.at_risk === 2 && found.churned === 3 && found.came_back === 1,
        JSON.stringify(found),
      );
      check(
        "...and a churned person counts as still visiting only for a visit on one of the 21 Brisbane days ending on the reveal's date",
        found.watchers === 2,
        JSON.stringify(found),
      );
    }
    {
      // As of R1: Ada's, Gus's and Hal's picks at R0 are after it, so don't count.
      const found = change(await counts(R(1)), before.r1);
      check(
        `${NAME}() as of the reveal a week earlier counts as of that reveal, ignoring later picks`,
        isDeepStrictEqual(found, { ever_picked: 8, active: 3, at_risk: 2, churned: 3, came_back: 1, watchers: 2 }),
        JSON.stringify(found),
      );
    }
  } finally {
    await admin.from("picks").delete().in("user_id", ids);
    await admin.from("activity_days").delete().in("user_id", ids);
  }
}

// When people use Radia: activity_hours keeps which hours (0 to 23) of which
// Brisbane dates each person opened Radia, written only by record_visit() for
// its caller, and read or written directly by nobody. admin_usage_heatmap(
// p_from, p_to), for admins only, counts the different people in each hour of
// each weekday who visited, who first picked a song that's been revealed, and
// who answered the Midweek Mix: always 168 rows, with the first recorded day
// of visits on every one.
//
// It reuses whoCanSeeWhat()'s Sam, friend, group-mate and stranger, and
// adminFigures()'s Boss (an admin, whose friend and group-mate they are). Only
// the database decides what "now" is, so an earlier opening is made by moving
// Sam's stored rows back. The figures belong to four accounts that never log
// in, deleted at the end, with hours, picks and answers dated with the secret
// key around March of a year from 1950 to 1989 picked from the run's ID, so
// nobody else's are on those dates.
async function usageHeatmap(seeing, figures) {
  console.log("\nThe admin centre: when people use Radia");
  try {
    await recordedHoursChecks(seeing, figures);
    await usageHeatmapChecks(seeing, figures);
  } catch (error) {
    check("The usage heatmap checks ran to the end", false, error.message);
  }
}

// What's really stored for someone, read as the server (ignoring the rules),
// oldest first; null if it can't be read.
async function hoursOf(person) {
  const { data, error } = await admin.from("activity_hours").select("day, hour").eq("user_id", person.id).order("day").order("hour");
  return error ? null : data;
}

async function recordedHoursChecks({ sam, friend, groupMate: mate, stranger }, { boss }) {
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  // The Brisbane date and hour of a moment (UTC+10, no daylight saving).
  const brisbaneHour = (time) => {
    const there = new Date(time + 10 * HOUR).toISOString();
    return { day: there.slice(0, 10), hour: Number(there.slice(11, 13)) };
  };
  const recordVisit = async (person) => (await person.client.rpc("record_visit")).error;
  const visitsOf = async (person) => {
    const { data } = await admin.from("activity_days").select("visits").eq("user_id", person.id);
    return (data ?? []).reduce((total, row) => total + row.visits, 0);
  };
  const removeHours = (person) => admin.from("activity_hours").delete().eq("user_id", person.id);

  // These checks compare with the current hour, so don't start as it's ending.
  const left = HOUR - (serverNow() % HOUR);
  if (left < 45_000) await new Promise((resolve) => setTimeout(resolve, left + 3000));

  // --- Recording the hour ---------------------------------------------------------------
  // Earlier checks recorded visits for these people: start from nothing.
  for (const person of [sam, stranger]) await removeHours(person);
  const now = brisbaneHour(serverNow());
  {
    const error = await recordVisit(sam);
    const rows = await hoursOf(sam);
    check(
      "record_visit() records the caller in the current Brisbane date and hour",
      !error && isDeepStrictEqual(rows, [now]),
      error?.message ?? JSON.stringify({ rows, now }),
    );
    const { data } = await admin.from("activity_days").select("last_seen_at").eq("user_id", sam.id).eq("day", now.day).maybeSingle();
    check(
      "...in the same call that marks them as seen now",
      rows?.length === 1 && Math.abs(Date.parse(data?.last_seen_at ?? "") - serverNow()) < 15_000,
      JSON.stringify({ rows, seen: data }),
    );
  }
  {
    const errors = [await recordVisit(sam), ...(await Promise.all([recordVisit(sam), recordVisit(sam)]))].filter(Boolean);
    const rows = await hoursOf(sam);
    check("...once, however many times they come back in that hour, even twice at once", errors.length === 0 && isDeepStrictEqual(rows, [now]), errors[0]?.message ?? JSON.stringify(rows));
  }
  {
    // Opened in the hour before, and last seen 10 minutes ago: not a new visit.
    const before = brisbaneHour(serverNow() - HOUR);
    await admin.from("activity_hours").update(before).eq("user_id", sam.id);
    await admin.from("activity_days").update({ last_seen_at: new Date(serverNow() - 10 * MINUTE).toISOString() }).eq("user_id", sam.id);
    const visits = await visitsOf(sam);
    const error = await recordVisit(sam);
    const rows = await hoursOf(sam);
    check(
      "Coming back within 30 minutes but in the next hour records that hour too, without being a new visit",
      !error && visits > 0 && isDeepStrictEqual(rows, [before, now]) && (await visitsOf(sam)) === visits,
      error?.message ?? JSON.stringify({ rows, before, now }),
    );
  }
  {
    const samBefore = await hoursOf(sam);
    const error = await recordVisit(stranger);
    const rows = await hoursOf(stranger);
    check(
      "Someone else's visit is recorded for them alone, never for Sam",
      !error && isDeepStrictEqual(rows, [now]) && samBefore?.length === 2 && isDeepStrictEqual(await hoursOf(sam), samBefore),
      error?.message ?? JSON.stringify(rows),
    );
  }

  // --- Reading and writing activity_hours directly -----------------------------------------
  const everyone = [
    ["the person themselves", sam.client],
    ["a friend", friend.client],
    ["a group-mate", mate.client],
    ["a stranger", stranger.client],
    ["an admin", boss.client],
    ["a logged-out visitor", loggedOut],
  ];
  const stored = await hoursOf(sam);
  for (const [who, client] of everyone) {
    const { data, error } = await client.from("activity_hours").select("user_id, day, hour").eq("user_id", sam.id);
    check(`Sam's hours can't be read directly by ${who}`, stored?.length === 2 && (Boolean(error) || data.length === 0), `${data?.length} read`);
  }
  for (const [who, client] of everyone) {
    await client.from("activity_hours").insert({ user_id: sam.id, day: "2020-01-01", hour: 3 });
    const added = await hoursOf(sam);
    await client.from("activity_hours").update({ day: "2020-01-02" }).eq("user_id", sam.id);
    const changed = await hoursOf(sam);
    await client.from("activity_hours").delete().eq("user_id", sam.id);
    const removed = await hoursOf(sam);
    check(
      `...nor added to, changed or removed by ${who}`,
      stored?.length === 2 && [added, changed, removed].every((rows) => isDeepStrictEqual(rows, stored)),
      JSON.stringify({ added, changed, removed }),
    );
  }
  {
    const before = await hoursOf(stranger);
    await stranger.client.from("activity_hours").insert({ user_id: stranger.id, day: "2020-01-01", hour: 3 });
    check("...and nobody can add hours of their own directly", before?.length === 1 && isDeepStrictEqual(await hoursOf(stranger), before), JSON.stringify(await hoursOf(stranger)));
  }
}

async function usageHeatmapChecks({ sam, friend, groupMate: mate, stranger }, { boss }) {
  const NAME = "admin_usage_heatmap";
  const COUNTS = { visits: "visitors", picks: "pickers", mix: "mix_answerers" };
  const Y = oldYear(1950, 40);
  const iso = (time) => new Date(time).toISOString();
  // The first Monday in March that year, and the days around it. The period
  // is two weeks: day 0, a Monday, to day 13, a Sunday.
  const march = Date.UTC(Y, 2, 1);
  const monday = march + ((8 - new Date(march).getUTCDay()) % 7) * DAY;
  const day = (n) => iso(monday + n * DAY).slice(0, 10);
  const at = (n, clock) => iso(Date.parse(`${day(n)}T${clock}+10:00`)); // Brisbane time
  const answer = async (from, to) => {
    const { data, error } = await boss.client.rpc(NAME, { p_from: from, p_to: to });
    return error ? { error: error.code, message: error.message } : data;
  };
  // All 168 rows, with nobody in any cell but these (for each view, "weekday hour": people).
  const expected = ({ visits = {}, picks = {}, mix = {} }, since) =>
    Array.from({ length: 168 }, (_, index) => {
      const [weekday, hour] = [Math.floor(index / 24) + 1, index % 24];
      const cell = `${weekday} ${hour}`;
      return { weekday, hour, visitors: visits[cell] ?? 0, pickers: picks[cell] ?? 0, mix_answerers: mix[cell] ?? 0, visits_since: since };
    });
  // Each view's cells with anybody in them, to compare or to print.
  const busy = (rows) =>
    Array.isArray(rows)
      ? Object.fromEntries(
          Object.entries(COUNTS).map(([view, column]) => [
            view,
            Object.fromEntries(rows.filter((row) => row[column] !== 0).map((row) => [`${row.weekday} ${row.hour}`, row[column]])),
          ]),
        )
      : rows;

  // --- Refused for everyone but admins ------------------------------------------------------
  {
    const answered = [];
    for (const [who, client] of [
      ["a stranger", stranger.client],
      ["an admin's friend", friend.client],
      ["an admin's group-mate", mate.client],
      ["a logged-in non-admin", sam.client],
      ["a logged-out visitor", loggedOut],
    ]) {
      const { error } = await client.rpc(NAME, { p_from: day(0), p_to: day(13) });
      if (error?.code !== "42501") answered.push(`${who}: ${error ? error.code : "answered"}`);
    }
    check(`${NAME}() is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors`, answered.length === 0, answered.join("; "));
  }
  {
    const noEnd = await answer(day(0), null);
    const backwards = await answer(day(1), day(0));
    check(`${NAME}() refuses (22023) no end date, or a start after the end`, noEnd?.error === "22023" && backwards?.error === "22023", JSON.stringify([noEnd?.error, backwards?.error]));
  }

  const people = [];
  const prompts = [];
  try {
    for (const label of ["HeatAna", "HeatBen", "HeatCy", "HeatDot"]) people.push(await createTestPerson(label, { logIn: false }));
    const [ana, ben, cy, dot] = people;
    const setUp = [];
    const note = (label, { error }) => {
      if (error) setUp.push(`${label}: ${error.message}`);
    };

    // --- Visits -----------------------------------------------------------------------------
    const visit = (person, n, hour) => ({ user_id: person.id, day: day(n), hour });
    note(
      "visits",
      await admin.from("activity_hours").insert([
        // The day before the period (a Sunday) and the day after it (a Monday).
        visit(cy, -1, 5),
        visit(cy, 14, 5),
        // Ana on both Mondays at 6pm, and on the first Tuesday at 6pm.
        visit(ana, 0, 18),
        visit(ana, 7, 18),
        visit(ana, 1, 18),
        // Ben on the first Monday at 6pm: the period's first day.
        visit(ben, 0, 18),
        // Either side of Sunday's midnight.
        visit(cy, 6, 23),
        visit(cy, 7, 0),
        // The period's last day, a Sunday.
        visit(ben, 13, 7),
        visit(dot, 13, 7),
      ]),
    );

    // --- Song picks, by when they were first saved ----------------------------------------------
    // Their reveals were that July, well outside the period, unless given.
    let reveals = 0;
    const pick = (person, created, revealAt = new Date(Date.UTC(Y, 6, 1, 3) + reveals++ * DAY)) => ({ ...testPick(new Date(revealAt)), user_id: person.id, created_at: created });
    const { next } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);
    const { data: picks, error: picksError } = await admin
      .from("picks")
      .insert([
        // Ana on both Mondays at 6pm (the first a second before 7pm), and on a Tuesday at 6pm.
        pick(ana, at(0, "18:59:59")),
        pick(ana, at(7, "18:00:00")),
        pick(ana, at(1, "18:30:00")),
        // 7pm exactly.
        pick(ben, at(0, "19:00:00")),
        // The period's first moment, and its last second.
        pick(ben, at(0, "00:00:00")),
        pick(dot, at(13, "23:59:59")),
        // 14:00 UTC on a Sunday: Monday 12am in Brisbane.
        pick(cy, `${day(6)}T14:00:00.000Z`),
        // Just before the period and just after it, for reveals inside it.
        pick(cy, at(-1, "23:59:59"), at(6, "13:00:00")),
        pick(ana, at(14, "00:00:00"), at(13, "13:00:00")),
        // For the upcoming reveal: never counted until it has happened.
        pick(cy, at(2, "12:00:00"), next),
      ])
      .select("id, user_id, created_at, reveal_at");
    note("picks", { error: picksError });
    const pickAt = (person, created) => picks?.find((one) => one.user_id === person.id && Date.parse(one.created_at) === Date.parse(created))?.id ?? randomUUID();

    // --- Midweek Mix answers, to an open prompt and one that closes --------------------------------
    // (On the live database everyone could read a test prompt, so there are none.)
    const anasAnswers = [];
    if (!IS_LIVE) {
      const open = await gifTestPrompt("HeatOpen", 2002);
      const closed = await gifTestPrompt("HeatShut", 2008);
      prompts.push(open.prompt.id, closed.prompt.id);
      for (const [prompt, person, created] of [
        // Ana on both Mondays at 6pm.
        [open, ana, at(0, "18:59:59")],
        [closed, ana, at(7, "18:00:00")],
        [open, ben, at(1, "19:00:00")],
        [closed, cy, at(6, "18:00:00")],
        // The period's first moment, and its last second.
        [open, dot, at(0, "00:00:00")],
        [closed, dot, at(13, "23:59:59")],
        // Just before the period and just after it.
        [open, cy, at(-1, "23:59:59")],
        [closed, ben, at(14, "00:00:00")],
      ]) {
        const id = await prompt.answer(person, { asServer: true });
        if (person === ana) anasAnswers.push(id);
        note("a Midweek Mix answer's time", await admin.from("mix_answers").update({ created_at: created }).eq("id", id));
      }
      note("closing a prompt", await admin.from("mix_prompts").update({ closes_at: iso(serverNow() - DAY) }).eq("id", closed.prompt.id));
    }
    check("(Adding hours, picks and Midweek Mix answers with the secret key worked)", setUp.length === 0, setUp.join("; "));

    const { data: first } = await admin.from("activity_hours").select("day").order("day").limit(1).maybeSingle();
    const since = first?.day ?? "nothing recorded";
    const onTest = (cells) => (IS_LIVE ? {} : cells);
    const PERIOD = {
      visits: { "1 0": 1, "1 18": 2, "2 18": 1, "7 7": 2, "7 23": 1 },
      picks: { "1 0": 2, "1 18": 1, "1 19": 1, "2 18": 1, "7 23": 1 },
      mix: onTest({ "1 0": 1, "1 18": 1, "2 19": 1, "7 18": 1, "7 23": 1 }),
    };

    // --- The period's figures ---------------------------------------------------------------------
    const rows = await answer(day(0), day(13));
    const cells = busy(rows);
    {
      const places = Array.isArray(rows) ? rows.map((one) => `${one.weekday} ${one.hour}`) : rows;
      check(
        `${NAME}() gives an admin 168 rows, by weekday (1 is Monday) then hour, zeros included`,
        isDeepStrictEqual(places, expected({}, null).map((one) => `${one.weekday} ${one.hour}`)) && rows.every((one) => Object.values(COUNTS).every((column) => Number.isInteger(one[column]))),
        Array.isArray(rows) ? `${rows.length} rows` : JSON.stringify(rows),
      );
    }
    check(
      "...with only counts and the first recorded visit date, never names, IDs or songs",
      Array.isArray(rows) && rows.length > 0 && rows.every((one) => Object.keys(one).sort().join() === "hour,mix_answerers,pickers,visitors,visits_since,weekday"),
      JSON.stringify(Array.isArray(rows) ? rows[0] : rows),
    );
    check(
      "...visits: someone who came on two Mondays at 6pm counts once there, and once more on Tuesday at 6pm, with Sunday 11pm and Monday 12am apart",
      isDeepStrictEqual(cells?.visits, PERIOD.visits),
      JSON.stringify(cells?.visits ?? cells),
    );
    check(
      "...song picks: by when each was first saved, not its reveal, with 18:59:59 in 6pm, 19:00:00 in 7pm and 14:00 UTC on a Sunday in Monday 12am, each person once",
      isDeepStrictEqual(cells?.picks, PERIOD.picks),
      JSON.stringify(cells?.picks ?? cells),
    );
    check(
      "...and never a pick for a reveal still to come",
      Array.isArray(rows) && rows.length === 168 && picks?.length === 10 && !("3 12" in cells.picks),
      JSON.stringify(cells?.picks ?? cells),
    );
    if (!IS_LIVE) {
      check(
        "...Midweek Mix picks: by when each was answered, for the prompt that's open now and a closed one, each person once",
        isDeepStrictEqual(cells?.mix, PERIOD.mix),
        JSON.stringify(cells?.mix ?? cells),
      );
    }
    check(
      "...and the first day recorded in the whole table on every row, even before the period",
      Array.isArray(rows) && rows.length === 168 && since <= day(-1) && rows.every((one) => one.visits_since === since),
      JSON.stringify({ since, got: Array.isArray(rows) ? rows[0]?.visits_since : rows }),
    );
    {
      const before = await answer(day(-1), day(-1));
      const after = await answer(day(14), day(14));
      check(
        "...and for a period of one day, that Brisbane day alone: the days either side of the period are left out of it",
        isDeepStrictEqual(before, expected({ visits: { "7 5": 1 }, picks: { "7 23": 1 }, mix: onTest({ "7 23": 1 }) }, since)) &&
          isDeepStrictEqual(after, expected({ visits: { "1 5": 1 }, picks: { "1 0": 1 }, mix: onTest({ "1 0": 1 }) }, since)),
        JSON.stringify([busy(before), busy(after)]),
      );
    }
    {
      // Nobody else has anything this early, so it adds only the day before the period.
      const all = await answer(null, day(13));
      const ALL = { visits: { ...PERIOD.visits, "7 5": 1 }, picks: { ...PERIOD.picks, "7 23": 2 }, mix: onTest({ ...PERIOD.mix, "7 23": 2 }) };
      check("With no start date, it counts everything up to the end date", isDeepStrictEqual(all, expected(ALL, since)), JSON.stringify(busy(all)));
    }
    {
      const quiet = await answer(day(60), day(70));
      check("With nobody in the period, it still gives all 168 rows, each 0", isDeepStrictEqual(quiet, expected({}, since)), JSON.stringify(busy(quiet)));
    }

    // --- Changing, revealing and removing ------------------------------------------------------------
    {
      const edited = [
        await admin
          .from("picks")
          .update({ caption: "Changed my mind", track_name: "Another song", spotify_track_id: "TestTrack0000000000002", spotify_url: "https://open.spotify.com/track/TestTrack0000000000002" })
          .eq("id", pickAt(ana, at(0, "18:59:59")))
          .select("id"),
      ];
      if (!IS_LIVE) edited.push(await admin.from("mix_answers").update({ caption: "A new caption" }).eq("id", anasAnswers[0]).select("id"));
      const again = await answer(day(0), day(13));
      check(
        "Changing a pick's song and caption, or an answer's caption, neither moves it from its first hour nor adds another",
        edited.every(({ data, error }) => !error && data.length === 1) && isDeepStrictEqual(again, expected(PERIOD, since)),
        JSON.stringify(busy(again)),
      );
    }
    {
      const { data, error } = await admin
        .from("picks")
        .update({ reveal_at: iso(serverNow() - 5000) })
        .eq("id", pickAt(cy, at(2, "12:00:00")))
        .select("id");
      const revealed = await answer(day(0), day(13));
      check(
        "A pick counts once its reveal has happened, in the hour it was first saved",
        !error && data.length === 1 && isDeepStrictEqual(revealed, expected({ ...PERIOD, picks: { ...PERIOD.picks, "3 12": 1 } }, since)),
        error?.message ?? JSON.stringify(busy(revealed)),
      );
    }
    {
      const { data, error } = await admin.from("picks").delete().eq("id", pickAt(ben, at(0, "19:00:00"))).select("id");
      const without = busy(await answer(day(0), day(0)));
      check(
        "A pick that was removed doesn't count",
        !error && data.length === 1 && isDeepStrictEqual(without?.picks, { "1 0": 1, "1 18": 1 }),
        error?.message ?? JSON.stringify(without),
      );
    }

    // --- What the table accepts -------------------------------------------------------------
    {
      const add = async (hour) => (await admin.from("activity_hours").insert(visit(ana, 20, hour))).error?.code;
      const codes = [await add(0), await add(23), await add(-1), await add(24), await add(0)];
      check(
        "activity_hours takes hours 0 to 23 only, and each person, date and hour once",
        isDeepStrictEqual(codes, [undefined, undefined, "23514", "23514", "23505"]),
        JSON.stringify(codes),
      );
    }

    // --- When an account is deleted ----------------------------------------------------------
    {
      const before = await hoursOf(dot);
      await deletePerson(dot);
      people.splice(people.indexOf(dot), 1);
      const after = await hoursOf(dot);
      const left = await answer(day(13), day(13));
      check(
        "Deleting an account deletes its hours, and takes it out of every figure",
        before?.length === 1 && after?.length === 0 && isDeepStrictEqual(left, expected({ visits: { "7 7": 1 } }, since)),
        JSON.stringify({ before, after, left: busy(left) }),
      );
    }
  } finally {
    for (const person of people) await deletePerson(person);
    if (prompts.length) await admin.from("mix_prompts").update({ closes_at: iso(serverNow() - DAY) }).in("id", prompts);
  }
}

// Retention on the admin Overview: record_reveal_open(p_reveal_at) keeps the
// first time a picker's Feed showed a revealed week's picks (reveal_opens,
// one row per person per reveal, which nobody reads or writes directly), and
// two admin-only functions count people by revealed week
// (admin_retention_weeks) and by join week (admin_cohorts).
//
// It reuses whoCanSeeWhat()'s Sam, friend, group-mate and stranger, and
// adminFigures()'s Boss (an admin, whose friend and group-mate they are). The
// figures use accounts made with the secret key that never log in, with their
// created_at, picks and opens written with the secret key around a Sunday in
// March of a year chosen from this run's id (1990 to 2019). The counts cover
// everyone, so each is checked as the change from what the function gave
// before. app_settings.reveal_tracking_started_at moves into that time for a
// moment, and is put back afterwards (and in cleanUp, if it stops early).
// The reporting schema (anonymous figures for the weekly report) is only for
// the radia_reporter login, never for the app's API, whoever asks.
async function reportingHidden({ sam }) {
  console.log("\nReporting views");
  for (const [who, client] of [
    ["Logged-out visitors", loggedOut],
    ["Signed-in people", sam.client],
    ["The secret key", admin],
  ]) {
    const { data, error } = await client.schema("reporting").from("people").select("person").limit(1);
    check(`${who} can't read the reporting views through the API`, Boolean(error) && !data, "it answered");
  }
}

async function adminRetention(seeing, figures) {
  console.log("\nThe admin centre: retention");
  try {
    await revealOpensChecks(seeing, figures);
    await adminRetentionChecks(seeing, figures);
  } catch (error) {
    check("The retention checks ran to the end", false, error.message);
  } finally {
    await restoreRevealTracking();
  }
}

async function restoreRevealTracking() {
  if (revealTrackingToRestore === undefined) return;
  const { error } = await admin.from("app_settings").update({ reveal_tracking_started_at: revealTrackingToRestore }).eq("id", true);
  if (error) console.log(`Couldn't put reveal_tracking_started_at back: ${error.message}`);
  else revealTrackingToRestore = undefined;
}

async function revealOpensChecks({ sam, friend, groupMate: mate, stranger }, { boss }) {
  const HOUR = 60 * 60 * 1000;
  const TABLE = "reveal_opens";
  const iso = (time) => new Date(time).toISOString();
  // Turned away because the function or table doesn't exist, rather than by the rules.
  const NOT_THERE = ["PGRST202", "PGRST204", "PGRST205", "42P01", "42703", "42883"];
  const why = (error) => (error ? `${error.code}: ${error.message}` : "no error");
  const record = (client, revealAt) => client.rpc("record_reveal_open", { p_reveal_at: revealAt });
  // What's really stored, read as the server (null if it can't be read).
  const opensOf = async (person) => {
    const { data, error } = await admin.from(TABLE).select("user_id, reveal_at, opened_at").eq("user_id", person.id);
    return error ? null : data;
  };

  const revealed = iso(serverNow() - 2 * HOUR);
  const upcoming = iso(serverNow() + 3 * DAY);
  const { data: picks, error: picksError } = await admin
    .from("picks")
    .insert([revealed, upcoming].map((revealAt) => ({ ...testPick(new Date(revealAt)), user_id: sam.id })))
    .select("id");
  if (picksError) throw new Error(`Couldn't add Sam's picks: ${picksError.message}`);
  const everyone = [sam, friend, mate, stranger, boss];

  try {
    // --- Recording ----------------------------------------------------------------------------
    {
      const { error } = await record(loggedOut, revealed);
      check("record_reveal_open() is refused (42501) for logged-out visitors", error?.code === "42501", why(error));
    }
    {
      const { error } = await record(sam.client, upcoming);
      const stored = await opensOf(sam);
      check(
        "record_reveal_open() for a reveal still to come succeeds silently and stores nothing, even with a pick for it",
        !error && isDeepStrictEqual(stored, []),
        `${why(error)}, stored ${JSON.stringify(stored)}`,
      );
    }
    for (const [who, person] of [["a friend", friend], ["a group-mate", mate], ["a stranger", stranger]]) {
      const { error } = await record(person.client, revealed);
      const stored = await opensOf(person);
      check(
        `...and for ${who} of the picker with no pick of their own that week, the same`,
        !error && isDeepStrictEqual(stored, []),
        `${why(error)}, stored ${JSON.stringify(stored)}`,
      );
    }
    {
      const stored = await opensOf(sam);
      check("...and nothing was stored for the picker by any of them", isDeepStrictEqual(stored, []), JSON.stringify(stored));
    }
    const called = serverNow();
    const { error: firstError } = await record(sam.client, revealed);
    const first = await opensOf(sam);
    check(
      "record_reveal_open() stores the caller's own open, with the time now, for a revealed week they picked in",
      !firstError &&
        first?.length === 1 &&
        Date.parse(first[0].reveal_at) === Date.parse(revealed) &&
        Math.abs(Date.parse(first[0].opened_at) - called) < 60_000,
      `${why(firstError)}, stored ${JSON.stringify(first)}`,
    );
    await new Promise((resolve) => setTimeout(resolve, 1100));
    {
      const { error } = await record(sam.client, revealed);
      const again = await opensOf(sam);
      check(
        "...and opening it again changes nothing: the first time is kept",
        !error && again?.length === 1 && isDeepStrictEqual(again, first),
        `${why(error)}, stored ${JSON.stringify(again)}`,
      );
    }

    // --- The table itself ----------------------------------------------------------------------
    const callers = [
      ["the person themselves", sam.client],
      ["a friend", friend.client],
      ["a group-mate", mate.client],
      ["a stranger", stranger.client],
      ["an admin", boss.client],
      ["a logged-out visitor", loggedOut],
    ];
    {
      const read = [];
      for (const [who, client] of callers) {
        const { data, error } = await client.from(TABLE).select("*");
        const kept = error ? !NOT_THERE.includes(error.code) : data.length === 0;
        if (!kept) read.push(`${who}: ${error ? why(error) : `${data.length} row(s)`}`);
      }
      check(
        `Nobody reads ${TABLE}: not the person themselves, a friend, a group-mate, a stranger, an admin or a logged-out visitor`,
        first?.length === 1 && read.length === 0,
        read.join("; "),
      );
    }
    {
      const wrote = [];
      const other = iso(serverNow() - 9 * DAY);
      for (const [who, client] of callers) {
        const owner = everyone.find((person) => person.client === client) ?? stranger;
        const tries = {
          insert: await client.from(TABLE).insert({ user_id: owner.id, reveal_at: other, opened_at: other }),
          update: await client.from(TABLE).update({ opened_at: other }).eq("user_id", sam.id),
          delete: await client.from(TABLE).delete().eq("user_id", sam.id),
        };
        if (!tries.insert.error) wrote.push(`${who}: insert was accepted`);
        for (const [what, { error }] of Object.entries(tries)) {
          if (error && NOT_THERE.includes(error.code)) wrote.push(`${who}: ${what}: ${why(error)}`);
        }
      }
      const stored = [];
      for (const person of everyone) stored.push(...((await opensOf(person)) ?? ["unreadable"]));
      check(
        "...and nobody adds, changes or removes a row in it either",
        first?.length === 1 && wrote.length === 0 && isDeepStrictEqual(stored, first),
        [...wrote, `stored ${JSON.stringify(stored)}`].join("; "),
      );
    }
    {
      const gone = await createTestPerson("RetentionGone", { logIn: false });
      const { error } = await admin.from(TABLE).insert({ user_id: gone.id, reveal_at: revealed, opened_at: revealed });
      const before = await opensOf(gone);
      await deletePerson(gone);
      const after = await opensOf(gone);
      check(
        "Deleting an account deletes its opens",
        !error && before?.length === 1 && isDeepStrictEqual(after, []),
        `${why(error)}, before ${JSON.stringify(before)}, after ${JSON.stringify(after)}`,
      );
    }
  } finally {
    await admin.from(TABLE).delete().in("user_id", everyone.map((person) => person.id));
    await admin.from("picks").delete().in("id", picks.map((pick) => pick.id));
  }
}

async function adminRetentionChecks({ sam, friend, groupMate: mate, stranger }, { boss }) {
  const WEEKS_FN = "admin_retention_weeks";
  const COHORTS_FN = "admin_cohorts";
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const WEEK = 7 * DAY;
  const iso = (time) => new Date(time).toISOString();
  const why = (error) => (error ? `${error.code}: ${error.message}` : "no error");
  const Y = oldYear(1990, 30);
  // R(0): the first Sunday from 15 March, at 1pm in Brisbane (03:00 UTC).
  let r0 = Date.UTC(Y, 2, 15, 3);
  while (new Date(r0).getUTCDay() !== 0) r0 += DAY;
  const R = (weeksBefore) => r0 - weeksBefore * WEEK;

  // --- Who may call them, and what they refuse ----------------------------------------------------
  const { next } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);
  for (const name of [WEEKS_FN, COHORTS_FN]) {
    const answered = [];
    for (const [who, client] of [
      ["a stranger", stranger.client],
      ["an admin's friend", friend.client],
      ["an admin's group-mate", mate.client],
      ["a logged-in non-admin", sam.client],
      ["a logged-out visitor", loggedOut],
    ]) {
      const { error } = await client.rpc(name, { p_latest: iso(r0), p_weeks: 5 });
      if (error?.code !== "42501") answered.push(`${who}: ${why(error)}`);
    }
    check(
      `${name}() is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors`,
      answered.length === 0,
      answered.join("; "),
    );
    const { error } = await boss.client.rpc(name, { p_latest: iso(r0), p_weeks: 5 });
    check(`...and ${name}() answers for an admin`, !error, why(error));

    const allowed = [];
    for (const [what, time] of [
      ["the upcoming reveal", next],
      ["a minute from now", serverNow() + MINUTE],
    ]) {
      const { data, error: refusal } = await boss.client.rpc(name, { p_latest: iso(time), p_weeks: 1 });
      if (refusal?.code !== "22023" || data?.length) allowed.push(`${what}: ${why(refusal)}, with ${JSON.stringify(data)}`);
    }
    check(`${name}() refuses (22023) a reveal still to come, even for an admin`, allowed.length === 0, allowed.join("; "));
  }
  {
    const answers = [];
    for (const weeks of [0, 27]) {
      const { error } = await boss.client.rpc(WEEKS_FN, { p_latest: iso(r0), p_weeks: weeks });
      if (error?.code !== "22023") answers.push(`${weeks}: ${why(error)}`);
    }
    check(`${WEEKS_FN}() refuses (22023) 0 or 27 weeks`, answers.length === 0, answers.join("; "));
  }

  // --- Setting up the figures -----------------------------------------------------------------------
  const setUp = [];
  const note = (label, { error }) => {
    if (error) setUp.push(`${label}: ${error.message}`);
  };
  // Tracking began a day after R(4), so R(4) is untracked and R(3) on are tracked.
  const trackingStart = R(4) + DAY;
  {
    const { data, error } = await admin.from("app_settings").select("reveal_tracking_started_at").single();
    check("app_settings has reveal_tracking_started_at, filled in", !error && Boolean(data?.reveal_tracking_started_at), error ? why(error) : JSON.stringify(data));
    if (!error) {
      revealTrackingToRestore = data.reveal_tracking_started_at;
      note("moving reveal_tracking_started_at", await admin.from("app_settings").update({ reveal_tracking_started_at: iso(trackingStart) }).eq("id", true));
    }
  }

  const weeksAsAdmin = async (latest, weeks) => {
    const { data, error } = await boss.client.rpc(WEEKS_FN, { p_latest: iso(latest), p_weeks: weeks });
    return error ? { error: why(error) } : data;
  };
  const cohortsAsAdmin = async (latest, weeks) => {
    const { data, error } = await boss.client.rpc(COHORTS_FN, { p_latest: iso(latest), p_weeks: weeks });
    return error ? { error: why(error) } : data;
  };
  const before = {
    weeks: await weeksAsAdmin(R(0), 5),
    cohorts: await cohortsAsAdmin(R(0), 5),
    earlier: await cohortsAsAdmin(R(1), 4),
  };

  // Each person's joining time, the reveals they picked for, and their opens.
  const people = {
    // Joined exactly at R(3), so R(3) is their first reveal. Stopped, then came back.
    Ann: { joined: R(3), picks: [R(3), R(2), R(0)], opens: [[R(3), R(3) + MINUTE], [R(2), R(2) + DAY]] },
    // Joined a moment after R(3), so R(2) is. Opened R(2) a moment over 24 hours after it.
    Bea: { joined: R(3) + 1, picks: [R(2), R(1)], opens: [[R(2), R(2) + DAY + 1], [R(1), R(1) + HOUR]] },
    // First reveal R(2), but first picked a week later.
    Cat: { joined: R(3) + 3 * DAY, picks: [R(1)], opens: [] },
    // First reveal R(5), before the five weeks looked at. Opened R(4), before tracking began.
    Dan: { joined: R(5) - DAY, picks: [R(5), R(4), R(0)], opens: [[R(4), R(4) + HOUR]] },
    // Joined for R(0) and didn't pick.
    Eve: { joined: R(1) + DAY, picks: [], opens: [] },
    // Joined 10 minutes before R(0), and picked.
    Fay: { joined: R(0) - 10 * MINUTE, picks: [R(0)], opens: [] },
    // Joined since R(0): in nothing yet.
    Gil: { joined: R(0) + HOUR, picks: [], opens: [] },
  };
  for (const [label, person] of Object.entries(people)) {
    person.id = (await createTestPerson(`Retention${label}`, { logIn: false })).id;
    note(`${label}'s created_at`, await admin.from("profiles").update({ created_at: iso(person.joined) }).eq("id", person.id));
  }
  const all = Object.values(people);
  const ids = all.map((person) => person.id);
  try {
    note("picks", await admin.from("picks").insert(all.flatMap(({ id, picks }) => picks.map((at) => ({ ...testPick(new Date(at)), user_id: id })))));
    note(
      "opens",
      await admin
        .from("reveal_opens")
        .insert(all.flatMap(({ id, opens }) => opens.map(([at, opened]) => ({ user_id: id, reveal_at: iso(at), opened_at: iso(opened) })))),
    );
    check("(Setting up the retention figures with the secret key worked)", setUp.length === 0, setUp.join("; "));

    // --- admin_retention_weeks -------------------------------------------------------------------------
    const rows = await weeksAsAdmin(R(0), 5);
    const list = Array.isArray(rows) ? rows : [];
    {
      const columns = "new_accounts,new_picked,opened,picked,picked_again,previous_picked,reveal_at,tracked_since";
      check(
        `${WEEKS_FN}() gives counts and dates only, one row per reveal, oldest first, ending at p_latest`,
        list.length === 5 &&
          list.every((row, index) => Object.keys(row).sort().join() === columns && Date.parse(row.reveal_at) === R(4 - index)),
        JSON.stringify(rows),
      );
    }
    // Each reveal's change in a column (null stays null), oldest first.
    const changes = (column) =>
      list.map((row, index) => (row[column] === null || row[column] === undefined ? row[column] : row[column] - (before.weeks[index]?.[column] ?? NaN)));
    for (const [what, column, expected] of [
      ["counts who picked for each reveal", "picked", [1, 1, 2, 2, 3]],
      ["counts who picked the week before, the week before the first row included", "previous_picked", [1, 1, 1, 2, 2]],
      ["counts how many of the week before's pickers picked again, not someone who came back after a gap", "picked_again", [1, 0, 1, 1, 0]],
      [
        "counts new accounts at their first reveal: joining exactly at a reveal belongs to it, a moment later to the next, and 10 minutes before still counts",
        "new_accounts",
        [0, 1, 2, 0, 2],
      ],
      ["counts how many new accounts picked in their first reveal, not one who first picked later", "new_picked", [0, 1, 1, 0, 1]],
      [
        "counts pickers' opens up to exactly 24 hours after the reveal and no later, with null for a reveal before tracking began",
        "opened",
        [null, 1, 1, 1, 0],
      ],
    ]) {
      const found = changes(column);
      check(`${WEEKS_FN}() ${what}`, isDeepStrictEqual(found, expected), JSON.stringify({ found, expected }));
    }
    check(
      `${WEEKS_FN}() gives when tracking began`,
      list.length === 5 && list.every((row) => Date.parse(row.tracked_since) === trackingStart),
      JSON.stringify(list.map((row) => row.tracked_since)),
    );
    {
      const longest = await weeksAsAdmin(R(0), 26);
      check(
        `${WEEKS_FN}() gives 26 rows for 26 weeks, empty weeks included`,
        Array.isArray(longest) && longest.length === 26 && Date.parse(longest[0].reveal_at) === R(25),
        JSON.stringify(Array.isArray(longest) ? longest.length : longest),
      );
    }
    {
      const [recent] = [await weeksAsAdmin(serverNow() - 23 * HOUR, 1)].flat();
      const [final] = [await weeksAsAdmin(serverNow() - 25 * HOUR, 1)].flat();
      check(
        `${WEEKS_FN}() gives no open figure (null) for a reveal under 24 hours old, and one after that`,
        recent?.opened === null && typeof final?.opened === "number",
        JSON.stringify({ recent, final }),
      );
    }

    // --- admin_cohorts -----------------------------------------------------------------------------------
    // Rows as { "<weeks before R(0)> week <n>": [accounts, picked] }, as the
    // change from before, leaving out rows that didn't change.
    const cohortChanges = (after, earlier) => {
      if (!Array.isArray(after) || !Array.isArray(earlier)) return { after, earlier };
      const keyOf = (row) => `R${(r0 - Date.parse(row.first_reveal_at)) / WEEK} week ${row.week}`;
      const was = new Map(earlier.map((row) => [keyOf(row), row]));
      return Object.fromEntries(
        after
          .map((row) => [keyOf(row), [row.accounts - (was.get(keyOf(row))?.accounts ?? 0), row.picked - (was.get(keyOf(row))?.picked ?? 0)]])
          .filter(([, [accounts, picked]]) => accounts !== 0 || picked !== 0)
          .sort(([one], [other]) => one.localeCompare(other)),
      );
    };
    const cohorts = await cohortsAsAdmin(R(0), 5);
    {
      const found = cohortChanges(cohorts, before.cohorts);
      const expected = {
        // Eve and Fay, whose first reveal is the latest one.
        "R0 week 1": [2, 1],
        // Bea and Cat.
        "R2 week 1": [2, 1],
        "R2 week 2": [2, 2],
        "R2 week 3": [2, 0],
        // Ann, who missed her third week and came back.
        "R3 week 1": [1, 1],
        "R3 week 2": [1, 1],
        "R3 week 3": [1, 0],
        "R3 week 4": [1, 1],
      };
      check(
        `${COHORTS_FN}() counts each join week's accounts, and who of them picked in each revealed week since, leaving out earlier join weeks and people yet to have a first reveal`,
        isDeepStrictEqual(found, expected),
        JSON.stringify(found),
      );
    }
    check(
      `${COHORTS_FN}() gives counts and dates only, with no row for a join week nobody joined in`,
      Array.isArray(cohorts) &&
        cohorts.length > 0 &&
        cohorts.every((row) => Object.keys(row).sort().join() === "accounts,first_reveal_at,picked,week" && row.accounts > 0),
      JSON.stringify(cohorts),
    );
    {
      const found = cohortChanges(await cohortsAsAdmin(R(1), 4), before.earlier);
      check(
        `${COHORTS_FN}() as of an earlier reveal has only the weeks revealed by then`,
        isDeepStrictEqual(found, { "R2 week 1": [2, 1], "R2 week 2": [2, 2], "R3 week 1": [1, 1], "R3 week 2": [1, 1], "R3 week 3": [1, 0] }),
        JSON.stringify(found),
      );
    }
  } finally {
    await admin.from("reveal_opens").delete().in("user_id", ids);
    await admin.from("picks").delete().in("user_id", ids);
  }
}

// The Users table's retention columns: admin_users(p_latest) works out, for
// each account, the reveals they were eligible for (p_latest and those 7 days
// apart before it, at or after they joined) and picked for, their latest 4,
// their streak, whether they picked for their first one, their tracked picks
// and how many of those they opened within 24 hours, and how many reveals ago
// they last picked. Admins only, and never for a reveal still to come.
//
// It reuses whoCanSeeWhat()'s Sam, friend, group-mate and stranger, and
// adminFigures()'s Boss (an admin, whose friend and group-mate they are). The
// people measured are made with the secret key and never log in, with their
// created_at, picks and opens written with the secret key, most of them around
// a Sunday in March of a year chosen from this run's id (1990 to 2019).
// app_settings.reveal_tracking_started_at moves into that time for a moment,
// and is put back afterwards (and in cleanUp, if it stops early).
async function adminUserRetention(seeing, figures) {
  console.log("\nThe admin centre: retention columns on the Users table");
  try {
    await adminUserRetentionChecks(seeing, figures);
  } catch (error) {
    check("The Users table's retention checks ran to the end", false, error.message);
  } finally {
    await restoreRevealTracking();
  }
}

async function adminUserRetentionChecks({ sam, friend, groupMate: mate, stranger }, { boss }) {
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const WEEK = 7 * DAY;
  const iso = (time) => new Date(time).toISOString();
  const why = (error) => (error ? `${error.code}: ${error.message}` : "no error");
  const NEW_COLUMNS = [
    "eligible_reveals",
    "eligible_picked",
    "recent_reveals",
    "recent_picked",
    "streak",
    "first_reveal_picked",
    "tracked_picks",
    "tracked_opened",
    "reveals_since_pick",
  ];
  const Y = oldYear(1990, 30);
  // R(0): the first Sunday from 15 March, at 1pm in Brisbane (03:00 UTC).
  let r0 = Date.UTC(Y, 2, 15, 3);
  while (new Date(r0).getUTCDay() !== 0) r0 += DAY;
  const R = (weeksBefore) => r0 - weeksBefore * WEEK;
  const { previous: latest, next } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);

  // --- Who may call it, and what it refuses -----------------------------------------------------
  {
    const answered = [];
    for (const [who, client] of [
      ["a stranger", stranger.client],
      ["an admin's friend", friend.client],
      ["an admin's group-mate", mate.client],
      ["a logged-in non-admin", sam.client],
      ["a logged-out visitor", loggedOut],
    ]) {
      const { error } = await client.rpc("admin_users", { p_latest: iso(r0) });
      if (error?.code !== "42501") answered.push(`${who}: ${why(error)}`);
    }
    check(
      "admin_users(p_latest) is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors",
      answered.length === 0,
      answered.join("; "),
    );
    const { data, error } = await boss.client.rpc("admin_users", { p_latest: iso(r0) });
    check("...and answers for an admin", !error && data?.length > 0, why(error));
  }
  {
    const allowed = [];
    for (const [what, time] of [
      ["the upcoming reveal", next],
      ["a minute from now", serverNow() + MINUTE],
    ]) {
      const { data, error } = await boss.client.rpc("admin_users", { p_latest: iso(time) });
      if (error?.code !== "22023" || data?.length) allowed.push(`${what}: ${why(error)}, with ${data?.length ?? 0} row(s)`);
    }
    check("admin_users(p_latest) refuses (22023) a reveal still to come, even for an admin", allowed.length === 0, allowed.join("; "));
  }

  // --- Setting up the figures ---------------------------------------------------------------------
  const setUp = [];
  const note = (label, { error }) => {
    if (error) setUp.push(`${label}: ${error.message}`);
  };
  const setTracking = (time) => admin.from("app_settings").update({ reveal_tracking_started_at: time === null ? null : iso(time) }).eq("id", true);
  {
    const { data, error } = await admin.from("app_settings").select("reveal_tracking_started_at").single();
    if (error) throw new Error(`Couldn't read reveal_tracking_started_at: ${error.message}`);
    revealTrackingToRestore = data.reveal_tracking_started_at;
    // Tracking began at the very moment of R(3), so R(3) on are tracked and R(4) isn't.
    note("moving reveal_tracking_started_at", await setTracking(R(3)));
  }

  // Two reveals on their own weekly steps, either side of 24 hours ago.
  const under24 = serverNow() - 23 * HOUR;
  const over24 = serverNow() - 25 * HOUR;
  // Each person's joining time, the reveals they picked for, and their opens.
  const people = {
    // Eligible for 9 (R8 to R0), and picked for the last 6. Opened R3 at once,
    // R2 exactly 24 hours after it and R1 a moment later than that, never R0.
    // R5 and R4, one of them opened, came before tracking began.
    Ada: {
      joined: R(9) + DAY,
      picks: [R(5), R(4), R(3), R(2), R(1), R(0)],
      opens: [[R(4), R(4) + HOUR], [R(3), R(3) + MINUTE], [R(2), R(2) + DAY], [R(1), R(1) + DAY + 1]],
    },
    // Joined at the exact moment of R2.
    Bob: { joined: R(2), picks: [R(2), R(1)], opens: [[R(1), R(1) + HOUR]] },
    // Joined a second after R2, so the pick and open for it don't count.
    Cal: { joined: R(2) + 1000, picks: [R(2), R(0)], opens: [[R(2), R(2) + HOUR]] },
    // Eligible for one reveal only: picked, and missed (never picked).
    Dee: { joined: R(0) - 10 * MINUTE, picks: [R(0)], opens: [[R(0), R(0) + HOUR]] },
    Eli: { joined: R(1) + DAY, picks: [], opens: [] },
    // Joined since R0: nothing to measure yet.
    Fin: { joined: R(0) + HOUR, picks: [], opens: [] },
    // Last picked two reveals before the latest.
    Gus: { joined: R(5) + DAY, picks: [R(4), R(2)], opens: [[R(2), R(2) + HOUR]] },
    // Eligible for 31 reveals, picking for only the first.
    Hal: { joined: R(30), picks: [R(30)], opens: [] },
    // A pick an hour after R2 isn't for one of the weekly reveals.
    Ida: { joined: R(4) + DAY, picks: [R(2) + HOUR, R(0)], opens: [[R(2) + HOUR, R(2) + 2 * HOUR]] },
    // The present: one with a pick revealed 23 hours ago and the week before
    // it, one with a pick revealed 25 hours ago, and one for the upcoming pick.
    New: { joined: under24 - 8 * DAY, picks: [under24 - WEEK, under24], opens: [[under24 - WEEK, under24 - WEEK + HOUR], [under24, under24 + HOUR]] },
    Old: { joined: over24 - DAY, picks: [over24], opens: [[over24, over24 + HOUR]] },
    Una: { joined: latest - 2 * WEEK - HOUR, picks: [latest - 2 * WEEK, latest], opens: [] },
  };
  for (const [label, person] of Object.entries(people)) {
    person.id = (await createTestPerson(`UserRetention${label}`, { logIn: false })).id;
    note(`${label}'s created_at`, await admin.from("profiles").update({ created_at: iso(person.joined) }).eq("id", person.id));
  }
  const all = Object.values(people);
  const ids = all.map((person) => person.id);

  // admin_users' rows for the people above, by label.
  const rowsFor = async (args) => {
    const { data, error } = await boss.client.rpc("admin_users", args);
    const byId = new Map((data ?? []).map((row) => [row.user_id, row]));
    return { error, rows: Object.fromEntries(Object.entries(people).map(([label, person]) => [label, byId.get(person.id) ?? {}])) };
  };
  const only = (row, columns) => columns.map((column) => row[column]);
  // Checks some of the new columns for some people, naming whoever is wrong.
  const checkFigures = (what, { rows, error }, columns, expected) => {
    const wrong = Object.entries(expected)
      .filter(([label, values]) => !isDeepStrictEqual(only(rows[label], columns), values))
      .map(([label, values]) => `${label}: ${JSON.stringify(only(rows[label], columns))}, not ${JSON.stringify(values)}`);
    check(what, !error && wrong.length === 0, error ? why(error) : wrong.join("; "));
  };

  try {
    note("picks", await admin.from("picks").insert(all.flatMap(({ id, picks }) => picks.map((at) => ({ ...testPick(new Date(at)), user_id: id })))));
    note(
      "opens",
      await admin
        .from("reveal_opens")
        .insert(all.flatMap(({ id, opens }) => opens.map(([at, opened]) => ({ user_id: id, reveal_at: iso(at), opened_at: iso(opened) })))),
    );
    // Boss's friends, so pick_streaks (which follows the visibility rule) answers for them.
    // The owner switch may already have made some friendships, so clashes are ignored.
    note(
      "friendships with Boss",
      await admin.from("friendships").upsert(
        ids.flatMap((id) => [{ user_id: id, friend_id: boss.id }, { user_id: boss.id, friend_id: id }]),
        { onConflict: "user_id,friend_id", ignoreDuplicates: true },
      ),
    );
    check("(Setting up the Users table's figures with the secret key worked)", setUp.length === 0, setUp.join("; "));

    // --- The figures ----------------------------------------------------------------------------------
    const found = await rowsFor({ p_latest: iso(r0) });
    checkFigures(
      "admin_users(p_latest) counts the reveals each person was eligible for, and those they picked for, however far back",
      found,
      ["eligible_reveals", "eligible_picked"],
      { Ada: [9, 6], Gus: [5, 2], Hal: [31, 1] },
    );
    checkFigures(
      "...joining at the exact moment of a reveal counts it, and a second later doesn't (even with a pick for it)",
      found,
      ["eligible_reveals", "eligible_picked", "recent_reveals", "recent_picked"],
      { Bob: [3, 2, 3, 2], Cal: [2, 1, 2, 1] },
    );
    checkFigures(
      "...someone eligible for one reveal has 1 of 1 or 0 of 1",
      found,
      ["eligible_reveals", "eligible_picked", "recent_reveals", "recent_picked"],
      { Dee: [1, 1, 1, 1], Eli: [1, 0, 1, 0] },
    );
    checkFigures("...the latest 4 reveals, and how many of them they picked for", found, ["recent_reveals", "recent_picked"], {
      Ada: [4, 4],
      Gus: [4, 1],
      Hal: [4, 0],
    });
    checkFigures("...their streak back from the latest reveal, 0 for anyone who missed it", found, ["streak"], {
      Ada: [6],
      Bob: [0],
      Cal: [1],
      Dee: [1],
      Eli: [0],
      Gus: [0],
      Hal: [0],
    });
    {
      const { data, error } = await boss.client.rpc("pick_streaks", { people: ids, latest: iso(r0) });
      const streaks = new Map((data ?? []).map((row) => [row.user_id, row.streak]));
      const compared = ["Ada", "Bob", "Cal", "Dee", "Eli", "Gus", "Hal"].map((label) => [label, found.rows[label].streak, streaks.get(people[label].id) ?? 0]);
      check(
        "...the same streaks as pick_streaks gives",
        !error && compared.every(([, streak, same]) => streak === same),
        error ? why(error) : JSON.stringify(compared),
      );
    }
    checkFigures("...whether they picked for the first reveal they were eligible for", found, ["first_reveal_picked"], {
      Ada: [false],
      Bob: [true],
      Cal: [false],
      Dee: [true],
      Eli: [false],
      Hal: [true],
    });
    checkFigures("...how many reveals ago they last picked, and null for someone who never has", found, ["reveals_since_pick"], {
      Ada: [0],
      Bob: [1],
      Gus: [2],
      Hal: [30],
      Eli: [null],
    });
    checkFigures(
      "...their picks since tracking began (its very moment included), and those opened up to exactly 24 hours after the reveal and no later",
      found,
      ["tracked_picks", "tracked_opened"],
      { Ada: [4, 2], Bob: [2, 1], Cal: [1, 0], Dee: [1, 1], Eli: [0, 0], Gus: [1, 1], Hal: [0, 0] },
    );
    checkFigures(
      "...and leaves out a pick that isn't for one of the weekly reveals",
      found,
      ["eligible_reveals", "eligible_picked", "recent_picked", "tracked_picks", "tracked_opened"],
      { Ida: [4, 1, 1, 1, 0] },
    );
    checkFigures("...and gives someone with no eligible reveal yet zeros, and null for their first reveal and last pick", found, NEW_COLUMNS, {
      Fin: [0, 0, 0, 0, 0, null, 0, 0, null],
    });
    {
      const text = JSON.stringify(found.rows);
      check(
        "...without email addresses, songs, artists or captions",
        found.rows.Ada.eligible_picked === 6 && !text.includes(TEST_EMAIL_DOMAIN) && !/Test song|Test artist|Test album|A test caption|TestTrack/.test(text),
        text.slice(0, 200),
      );
    }

    // --- The 24 hours, and tracking that never began --------------------------------------------------------
    checkFigures(
      "A pick revealed under 24 hours ago is left out of the tracked picks, even when it's been opened",
      await rowsFor({ p_latest: iso(under24) }),
      ["eligible_picked", "tracked_picks", "tracked_opened"],
      { New: [2, 1, 1] },
    );
    checkFigures("...and one revealed over 24 hours ago is in them", await rowsFor({ p_latest: iso(over24) }), ["eligible_picked", "tracked_picks", "tracked_opened"], {
      Old: [1, 1, 1],
    });
    {
      const { error } = await setTracking(null);
      const untracked = await rowsFor({ p_latest: iso(r0) });
      checkFigures(
        "With no tracking start (null) nobody has any tracked picks, and the other figures stay",
        { ...untracked, error: error ?? untracked.error },
        ["eligible_picked", "tracked_picks", "tracked_opened"],
        { Ada: [6, 0, 0], Dee: [1, 0, 0] },
      );
      await setTracking(R(3));
    }

    // --- The upcoming pick ------------------------------------------------------------------------------------
    {
      const args = { p_latest: iso(latest) };
      const columns = [...NEW_COLUMNS, "picks"];
      const before = only((await rowsFor(args)).rows.Una, columns);
      const { error: addError } = await admin.from("picks").insert({ ...testPick(new Date(next)), user_id: people.Una.id });
      const during = only((await rowsFor(args)).rows.Una, columns);
      const { error: removeError } = await admin.from("picks").delete().eq("user_id", people.Una.id).eq("reveal_at", iso(next));
      const after = only((await rowsFor(args)).rows.Una, columns);
      check(
        "A pick for the upcoming reveal changes none of the figures, and nor does removing it",
        !addError &&
          !removeError &&
          isDeepStrictEqual(before.slice(0, 6), [3, 2, 3, 2, 1, true]) &&
          isDeepStrictEqual(during, before) &&
          isDeepStrictEqual(after, before),
        JSON.stringify({ before, during, after, add: why(addError), remove: why(removeError) }),
      );
    }

    // --- With no argument, as the live app calls it until this is deployed ----------------------------------------
    {
      const plain = await rowsFor(undefined);
      checkFigures("admin_users() with no argument still works, with every new column null", plain, NEW_COLUMNS, {
        Ada: NEW_COLUMNS.map(() => null),
        Fin: NEW_COLUMNS.map(() => null),
      });
      const existing = (row) => Object.fromEntries(Object.entries(row).filter(([column]) => !NEW_COLUMNS.includes(column)));
      check(
        "...and the existing columns the same as with p_latest",
        !plain.error && !found.error && plain.rows.Ada.picks === 6 && isDeepStrictEqual(existing(plain.rows.Ada), existing(found.rows.Ada)),
        JSON.stringify({ plain: existing(plain.rows.Ada), withLatest: existing(found.rows.Ada) }),
      );
    }
  } finally {
    await admin.from("reveal_opens").delete().in("user_id", ids);
    await admin.from("picks").delete().in("user_id", ids);
    await admin.from("friendships").delete().eq("user_id", boss.id).in("friend_id", ids);
    await admin.from("friendships").delete().eq("friend_id", boss.id).in("user_id", ids);
  }
}

// The admin centre's Notifications page: admin_notification_stats() gives one
// row of totals about accounts with a confirmed name. Each is counted once:
// confirmed (at least one registered device, whatever the saved answer), else
// by profiles.preferences' notificationsAnswer: later, declined, or no_answer
// (anything else, the answers from before the reset included). lost is the
// people who answered "on" with no device left (part of no_answer too). The
// device counts are per device, and the off_ counts are confirmed people with
// that switch off. Anyone who isn't an admin is refused (42501). The counts
// cover everyone, so each is checked as the change from what the function
// gave just before. The accounts are made with the secret key and never log
// in; Sam then does the same things himself, as the app does.
async function adminNotificationStats(seeing, figures) {
  console.log("\nThe admin centre: notifications");
  try {
    await adminNotificationStatsChecks(seeing, figures);
  } catch (error) {
    check("The admin notifications checks ran to the end", false, error.message);
  }
}

async function adminNotificationStatsChecks({ sam, friend, groupMate: mate, stranger }, { boss }) {
  const NAME = "admin_notification_stats";
  const SWITCHES = ["reminder", "reveal", "friend_request", "request_accepted", "comment", "mix"];
  const COLUMNS = [
    "people", "confirmed", "later", "declined", "no_answer", "lost",
    "devices_apple", "devices_google", "devices_other",
    ...SWITCHES.map((kind) => `off_${kind}`),
  ];

  // --- Refused for everyone but admins ------------------------------------------------------
  {
    const answered = [];
    for (const [who, client] of [
      ["a stranger", stranger.client],
      ["an admin's friend", friend.client],
      ["an admin's group-mate", mate.client],
      ["a logged-in non-admin", sam.client],
      ["a logged-out visitor", loggedOut],
    ]) {
      const { data, error } = await client.rpc(NAME);
      if (error?.code !== "42501") answered.push(`${who}: ${error ? error.code : `answered ${JSON.stringify(data)?.length ?? 0} characters`}`);
    }
    check(
      `${NAME}() is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors`,
      answered.length === 0,
      answered.join("; "),
    );
  }
  {
    const { data, error } = await boss.client.rpc(NAME);
    const row = Array.isArray(data) && data.length === 1 ? data[0] : {};
    check(
      `...and gives an admin one row of whole numbers: totals only, never names, IDs, device addresses or answers`,
      !error &&
        isDeepStrictEqual(Object.keys(row).sort(), [...COLUMNS].sort()) &&
        Object.values(row).every((value) => Number.isInteger(value) && value >= 0),
      error ? `${error.code} ${error.message}` : Object.keys(row).join(", "),
    );
    check(
      "...in which everyone is confirmed, later, declined or no_answer, and exactly one of them",
      !error && row.people > 0 && row.confirmed + row.later + row.declined + row.no_answer === row.people && row.lost <= row.no_answer,
      error ? `${error.code} ${error.message}` : JSON.stringify(row),
    );
  }

  // --- Counting --------------------------------------------------------------------------------
  const totals = async () => {
    const { data, error } = await boss.client.rpc(NAME);
    return error || data?.length !== 1 ? { error: error ? `${error.code} ${error.message}` : JSON.stringify(data) } : data[0];
  };
  // The totals that changed, and by how much, e.g. { later: 1, no_answer: -1 }.
  const change = (after, before) => {
    if (after.error || before.error) return { error: after.error ?? before.error };
    return Object.fromEntries(COLUMNS.map((column) => [column, after[column] - before[column]]).filter(([, by]) => by !== 0));
  };
  const changedBy = (description, found, expected) => check(description, isDeepStrictEqual(found, expected), JSON.stringify(found));

  const address = {
    apple: (label) => `https://web.push.apple.com/radia-db-test-${runId}-${label}`,
    appleRegion: (label) => `https://api.push.apple.com/radia-db-test-${runId}-${label}`,
    google: (label) => `https://fcm.googleapis.com/fcm/send/radia-db-test-${runId}-${label}`,
    // Mozilla's, with the others' names only in its path.
    mozilla: (label) => `https://updates.push.services.mozilla.com/wpush/web.push.apple.com/fcm.googleapis.com/radia-db-test-${runId}-${label}`,
    windows: (label) => `https://wns2.notify.windows.com/w/radia-db-test-${runId}-${label}`,
  };
  const allOff = Object.fromEntries(SWITCHES.map((kind) => [kind, false]));
  // Each account: its saved preferences, devices and switches (those off).
  const accounts = {
    // Confirmed, never answered.
    Ann: { devices: [address.apple("ann")], off: { reveal: false, comment: false } },
    // Confirmed whatever the answer, and once however many devices.
    Bea: {
      preferences: { notificationsAnswer: "declined" },
      devices: [address.appleRegion("bea"), address.google("bea"), address.mozilla("bea")],
      off: allOff,
    },
    Jon: { preferences: { notificationsAnswer: "on" }, devices: [address.windows("jon")], off: { reminder: false, mix: false } },
    // No device: by the answer.
    Cal: { preferences: { notificationsAnswer: "later" } },
    // Switches off, but not Confirmed, so in none of the off_ counts.
    Kim: { preferences: { notificationsAnswer: "later" }, off: allOff },
    Dee: { preferences: { notificationsAnswer: "declined" } },
    // No answer: none, "on" with no device (lost), an unexpected one, one that isn't words, and only old ones.
    Eve: {},
    Fay: { preferences: { notificationsAnswer: "on" } },
    Gil: { preferences: { notificationsAnswer: "Declined" } },
    Ida: { preferences: { notificationsAnswer: ["later"] } },
    Hue: { preferences: { notificationsSetup: "declined", notificationsPill: "confirmed" } },
  };
  const setUp = async (person, { preferences = {}, devices = [], off } = {}) => {
    const results = [await admin.from("profiles").update({ preferences }).eq("id", person.id)];
    if (devices.length > 0) {
      const rows = devices.map((endpoint) => ({ endpoint, user_id: person.id, p256dh: "p".repeat(87), auth: "a".repeat(22) }));
      results.push(await admin.from("push_subscriptions").insert(rows));
    }
    if (off) results.push(await admin.from("notification_settings").upsert({ user_id: person.id, ...off }));
    return results.flatMap(({ error }) => (error ? [`${person.label}: ${error.message}`] : []));
  };

  {
    const before = await totals();
    const problems = [];
    for (const [label, account] of Object.entries(accounts)) {
      problems.push(...(await setUp(await createTestPerson(`Notif${label}`, { logIn: false }), account)));
    }
    check("(Setting up the notifications accounts with the secret key worked)", problems.length === 0, problems.join("; "));
    const found = change(await totals(), before);
    const part = (columns) => (found.error ? found : Object.fromEntries(columns.map((column) => [column, found[column] ?? 0])));
    changedBy(
      `${NAME}() counts each account once: confirmed with any device whatever the answer, else by the answer, and lost for "on" without one`,
      part(COLUMNS.slice(0, 6)),
      { people: 11, confirmed: 3, later: 2, declined: 1, no_answer: 5, lost: 1 },
    );
    changedBy("...every device, by whose service it's at (Apple, Google or other, from the address's host)", part(COLUMNS.slice(6, 9)), {
      devices_apple: 2,
      devices_google: 1,
      devices_other: 2,
    });
    changedBy("...and switches off only for confirmed people", part(COLUMNS.slice(9)), {
      off_reminder: 2,
      off_reveal: 2,
      off_friend_request: 1,
      off_request_accepted: 1,
      off_comment: 2,
      off_mix: 2,
    });
  }
  {
    // A Google account that hasn't confirmed its name isn't counted at all.
    const before = await totals();
    const unconfirmed = await createGooglePerson("NotifGoogle", `Test NotifGoogle ${runId}`, { logIn: false });
    const problems = await setUp(unconfirmed, {
      preferences: { notificationsAnswer: "on" },
      devices: [address.google("unconfirmed")],
      off: allOff,
    });
    const found = change(await totals(), before);
    changedBy(
      "An account that hasn't confirmed its name is in none of the totals, nor are its devices and switches",
      problems.length > 0 ? { problems } : found,
      {},
    );
  }

  // --- The same as the app does it: Sam's own answers, device and switches -----------------------
  await admin.from("push_subscriptions").delete().eq("user_id", sam.id);
  await admin.from("notification_settings").delete().eq("user_id", sam.id);
  await admin.from("profiles").update({ preferences: {} }).eq("id", sam.id);
  let last = await totals();
  // What one of Sam's own calls changed.
  const after = async ({ error }) => {
    const now = await totals();
    const found = error ? { error: `${error.code} ${error.message}` } : change(now, last);
    last = now;
    return found;
  };
  const answer = (value) => sam.client.rpc("set_my_preference", { key: "notificationsAnswer", value });
  const phone = {
    p_endpoint: address.google("sam"),
    p_p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
    p_auth: randomBytes(16).toString("base64url"),
  };

  changedBy("Answering later moves someone from no_answer to later", await after(await answer("later")), { later: 1, no_answer: -1 });
  changedBy("...answering declined moves them to declined", await after(await answer("declined")), { later: -1, declined: 1 });
  changedBy(
    "...registering a device makes them confirmed, declined or not",
    await after(await sam.client.rpc("save_push_subscription", phone)),
    { confirmed: 1, declined: -1, devices_google: 1 },
  );
  const wrong = [];
  for (const kind of SWITCHES) {
    const off = await after(await sam.client.rpc("set_notification_setting", { p_kind: kind, p_on: false }));
    const on = await after(await sam.client.rpc("set_notification_setting", { p_kind: kind, p_on: true }));
    if (!isDeepStrictEqual([off, on], [{ [`off_${kind}`]: 1 }, { [`off_${kind}`]: -1 }])) wrong.push(`${kind}: ${JSON.stringify([off, on])}`);
  }
  check("...each switch they turn off, and on again, changes only its own count", wrong.length === 0, wrong.join("; "));
  changedBy("...answering on changes nothing while they have a device", await after(await answer("on")), {});
  changedBy(
    "...and without the device they're lost, and in no_answer",
    await after(await sam.client.rpc("remove_push_subscription", { p_endpoint: phone.p_endpoint })),
    { confirmed: -1, no_answer: 1, lost: 1, devices_google: -1 },
  );
}

// Feedback (send_feedback, has_sent_feedback, admin_feedback_summary,
// admin_feedback and the feedback table): people send survey answers as
// themselves, at most 10 in any 24 hours, and only admins read them. Nobody
// touches the table directly through the API, the sender included; only the
// secret key does (as these checks do, to see what's stored and to move
// sent_at back in time).
//
// Sam sends most of the feedback; a friend, a group-mate and a stranger to
// him, and a logged-out visitor, try to find out about it. Everything goes
// with the test accounts at the end.
async function feedback(seeing, figures) {
  console.log("\nFeedback");
  try {
    await feedbackChecks(seeing, figures);
  } catch (error) {
    check("The feedback checks ran to the end", false, error.message);
  }
}

async function feedbackChecks({ sam, friend, groupMate: mate, stranger }, { boss }) {
  const COLUMNS = ["id", "user_id", "display_name", "sent_at", "enjoyment", "ease", "recommend", "improvement", "problem"];
  const RATINGS = ["enjoyment", "ease", "recommend"];
  const HOUR = 60 * 60 * 1000;
  const ago = (ms) => new Date(serverNow() - ms).toISOString();
  const send = (person, answers) => person.client.rpc("send_feedback", answers);
  const hasSent = async (person) => {
    const { data, error } = await person.client.rpc("has_sent_feedback");
    return error ? `${error.code} ${error.message}` : data;
  };
  // What's really stored, oldest first, read as the server (ignoring the
  // rules); null if it can't be read.
  const storedBy = async (person) => {
    const { data, error } = await admin.from("feedback").select("*").eq("user_id", person.id).order("sent_at");
    return error ? null : data;
  };
  const answersIn = (row) => row && [row.enjoyment, row.ease, row.recommend, row.improvement, row.problem];
  const list = async () => {
    const { data, error } = await boss.client.rpc("admin_feedback");
    return error || !Array.isArray(data) ? null : data;
  };
  const summary = async () => {
    const { data, error } = await boss.client.rpc("admin_feedback_summary");
    return error || data?.length !== 1 ? null : data[0];
  };
  const say = (error) => (error ? `${error.code} ${error.message}` : "it worked");

  // --- Who can run what ------------------------------------------------------
  for (const [name, args] of [
    ["send_feedback", { p_enjoyment: 5 }],
    ["has_sent_feedback", undefined],
  ]) {
    const { error } = await loggedOut.rpc(name, args);
    check(`Logged-out visitors can't run ${name}() (42501)`, error?.code === "42501", say(error));
  }
  for (const name of ["admin_feedback_summary", "admin_feedback"]) {
    const answered = [];
    for (const [who, client] of [
      ["a stranger", stranger.client],
      ["an admin's friend", friend.client],
      ["an admin's group-mate", mate.client],
      ["a logged-in non-admin", sam.client],
      ["a logged-out visitor", loggedOut],
    ]) {
      const { error } = await client.rpc(name);
      if (error?.code !== "42501") answered.push(`${who}: ${say(error)}`);
    }
    check(
      `${name}() is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors`,
      answered.length === 0,
      answered.join("; "),
    );
    const { data, error } = await boss.client.rpc(name);
    check(`...and answers an admin`, !error && Array.isArray(data), say(error));
  }

  // --- Sending -----------------------------------------------------------------
  {
    const answers = await Promise.all([sam, friend, mate, stranger].map(hasSent));
    check("has_sent_feedback() is false for people who haven't sent any", answers.every((answer) => answer === false), answers.join("; "));
  }
  const before = await summary();
  {
    const { error } = await send(sam, {
      p_enjoyment: 4,
      p_ease: 5,
      p_recommend: 9,
      p_improvement: "  \n Two things:\n\nmore songs \n ",
      p_problem: "\tNothing  ",
    });
    const rows = await storedBy(sam);
    check(
      "Someone can send feedback, saved as them, with its text trimmed and the line breaks inside it kept",
      !error && rows?.length === 1 && isDeepStrictEqual(answersIn(rows[0]), [4, 5, 9, "Two things:\n\nmore songs", "Nothing"]),
      error ? say(error) : JSON.stringify(rows),
    );
    check(
      "...with the time it was sent",
      Math.abs(Date.parse(rows?.[0]?.sent_at ?? "") - serverNow()) < 60_000,
      rows?.[0]?.sent_at,
    );
  }
  {
    const answers = await Promise.all([sam, friend, mate, stranger].map(hasSent));
    check(
      "has_sent_feedback() is then true for them, and still false for their friend, group-mate and a stranger",
      isDeepStrictEqual(answers, [true, false, false, false]),
      answers.join("; "),
    );
  }
  {
    const results = [
      await send(sam, { p_recommend: 0 }),
      await send(sam, { p_ease: 1, p_improvement: " \n\t ", p_problem: "" }),
      await send(sam, { p_problem: "Only this" }),
    ];
    const rows = await storedBy(sam);
    check(
      "Any one answer is enough, 0 for inviting a friend included, and blank text is stored as null",
      results.every(({ error }) => !error) &&
        isDeepStrictEqual(rows?.slice(1).map(answersIn), [
          [null, null, 0, null, null],
          [null, 1, null, null, null],
          [null, null, null, null, "Only this"],
        ]),
      results.map(({ error }) => say(error)).join("; "),
    );
  }
  {
    const letters = "a".repeat(1000);
    const emoji = "😀".repeat(1000);
    const { error } = await send(sam, { p_improvement: `  ${letters}\n`, p_problem: emoji });
    const last = (await storedBy(sam))?.at(-1);
    check(
      "Exactly 1,000 characters are accepted once trimmed, an emoji counting as one",
      !error && last?.improvement === letters && last?.problem === emoji,
      say(error),
    );
  }

  // --- Refused, storing nothing ---------------------------------------------------
  {
    const count = (await storedBy(sam))?.length;
    const wrong = [];
    for (const answers of [
      {},
      { p_improvement: "  \n ", p_problem: "\t" },
      { p_enjoyment: 0 },
      { p_enjoyment: 6 },
      { p_ease: 0 },
      { p_ease: 6 },
      { p_recommend: -1 },
      { p_recommend: 11 },
      { p_enjoyment: 5, p_ease: 6 },
      { p_improvement: "a".repeat(1001) },
      { p_problem: "a".repeat(1001) },
      { p_problem: "😀".repeat(1001) },
    ]) {
      const { error } = await send(sam, answers);
      if (error?.code !== "22023") wrong.push(`${JSON.stringify(answers).slice(0, 60)}: ${say(error)}`);
    }
    check("A blank survey, a rating off its scale and text over 1,000 characters are refused (22023)", wrong.length === 0, wrong.join("; "));
    const { error } = await send(sam, { p_enjoyment: 4.5 });
    check("A fraction is refused, not rounded", Boolean(error) && !error.code.startsWith("PGRST"), say(error));
    check("...and none of them were stored", count === 5 && (await storedBy(sam))?.length === count, String(count));
  }
  {
    const google = await createGooglePerson("FeedbackGoogle", `Test FeedbackGoogle ${runId}`);
    const { error } = await send(google, { p_enjoyment: 5 });
    const rows = await storedBy(google);
    check("An account whose name isn't confirmed can't send feedback (42501)", error?.code === "42501" && rows?.length === 0, say(error));
  }

  // --- No direct access to the table --------------------------------------------------
  {
    const everyone = [
      ["the sender", sam.client],
      ["a friend", friend.client],
      ["a group-mate", mate.client],
      ["a stranger", stranger.client],
      ["an admin", boss.client],
      ["a logged-out visitor", loggedOut],
    ];
    const stored = await storedBy(sam);
    const total = async () => (await admin.from("feedback").select("*", { count: "exact", head: true }).in("user_id", createdUserIds)).count;
    const totalBefore = await total();
    const readers = [];
    for (const [who, client] of everyone) {
      const { data } = await client.from("feedback").select("*").eq("user_id", sam.id);
      if (data?.length) readers.push(who);
      const { count } = await client.from("feedback").select("*", { count: "exact", head: true });
      if (count) readers.push(`${who} (counting)`);
    }
    check(
      "Nobody can read the feedback table directly: not the sender, a friend, a group-mate, a stranger, an admin or a logged-out visitor",
      stored?.length > 0 && readers.length === 0,
      readers.join(", ") || "nothing is stored",
    );
    for (const [, client] of everyone) {
      await client.from("feedback").insert({ user_id: sam.id, enjoyment: 1 });
      await client.from("feedback").update({ improvement: "Changed" }).eq("user_id", sam.id);
      await client.from("feedback").delete().eq("user_id", sam.id);
    }
    await stranger.client.from("feedback").insert({ user_id: stranger.id, enjoyment: 1 });
    check(
      "...or add to it, change it or delete from it, their own included",
      stored?.length > 0 && isDeepStrictEqual(await storedBy(sam), stored) && totalBefore !== null && (await total()) === totalBefore,
      `${totalBefore} rows before, ${await total()} after`,
    );
  }

  // --- What admins read ------------------------------------------------------------------
  {
    const { error } = await send(friend, { p_ease: 2, p_improvement: "From a friend" });
    const rows = await list();
    const samsRows = rows?.filter((row) => row.user_id === sam.id) ?? [];
    check(
      "admin_feedback() gives an admin each response separately, with the sender's name and answers, and no email address",
      !error &&
        rows?.length > 0 &&
        rows.every((row) => isDeepStrictEqual(Object.keys(row).sort(), [...COLUMNS].sort())) &&
        samsRows.length === 5 &&
        new Set(samsRows.map((row) => row.id)).size === 5 &&
        samsRows.every((row) => row.display_name !== null) &&
        samsRows[0]?.display_name === (await actualName(sam.id)) &&
        isDeepStrictEqual(answersIn(samsRows.at(-1)), [4, 5, 9, "Two things:\n\nmore songs", "Nothing"]),
      JSON.stringify(rows?.[0] ?? null),
    );
    const times = rows?.map((row) => Date.parse(row.sent_at)) ?? [];
    check(
      "...newest first",
      times.length >= 6 && times.every((time, index) => index === 0 || time <= times[index - 1]) &&
        rows.findIndex((row) => row.user_id === friend.id) < rows.findIndex((row) => row.user_id === sam.id),
      `${times.length} rows`,
    );
  }
  {
    // Everyone's feedback counts, so this checks the change: Sam's five
    // responses and the friend's one.
    const after = await summary();
    const added = (column) => (before && after ? after[column] - before[column] : null);
    check(
      "admin_feedback_summary() counts every response, and for each rating only the people who answered it",
      isDeepStrictEqual(["responses", ...RATINGS.map((rating) => `${rating}_count`)].map(added), [6, 1, 3, 2]),
      JSON.stringify({ before, after }),
    );
    const sum = (row, rating) => (row?.[`${rating}_average`] ?? 0) * (row?.[`${rating}_count`] ?? 0);
    const sums = RATINGS.map((rating) => sum(after, rating) - sum(before, rating));
    check(
      "...and averages them, 0 included",
      after !== null && [4, 8, 9].every((expected, index) => Math.abs(sums[index] - expected) < 1e-6),
      JSON.stringify({ before, after }),
    );
    check(
      "...in one row of numbers, with no average (null) where nobody has answered",
      after !== null &&
        isDeepStrictEqual(
          Object.keys(after).sort(),
          ["responses", ...RATINGS.flatMap((rating) => [`${rating}_count`, `${rating}_average`])].sort(),
        ) &&
        [before, after].every((row) =>
          RATINGS.every((rating) => (row?.[`${rating}_count`] === 0 ? row[`${rating}_average`] === null : typeof row?.[`${rating}_average`] === "number")),
        ),
      JSON.stringify({ before, after }),
    );
  }

  // --- At most 10 in any 24 hours ------------------------------------------------------------
  {
    const results = [];
    for (let n = 1; n <= 10; n += 1) results.push(await send(stranger, { p_problem: `Number ${n}` }));
    const eleventh = await send(stranger, { p_problem: "Number 11" });
    check(
      "Someone can send 10 responses in a day, but not an 11th (54000)",
      results.every(({ error }) => !error) && eleventh.error?.code === "54000" && (await storedBy(stranger))?.length === 10,
      `${results.filter(({ error }) => error).length} refused of 10; the 11th: ${say(eleventh.error)}`,
    );
    // The group-mate hasn't sent any yet: 12 at the same moment.
    const together = await Promise.all(Array.from({ length: 12 }, (_, n) => send(mate, { p_problem: `Together ${n + 1}` })));
    const saved = together.filter(({ error }) => !error).length;
    const kept = (await storedBy(mate))?.length;
    check(
      "...however many they send at once: of 12 together, no more than 10 are stored",
      saved > 0 && saved <= 10 && kept === saved && together.every(({ error }) => !error || error.code === "54000"),
      `${saved} accepted, ${kept} stored; ${say(together.find(({ error }) => error)?.error)}`,
    );
    const { error: others } = await send(friend, { p_ease: 3 });
    check("One person reaching the limit doesn't stop anyone else", !others, say(others));
    const first = (await storedBy(stranger))?.[0];
    const moveFirst = async (sent_at) => (first ? (await admin.from("feedback").update({ sent_at }).eq("id", first.id)).error : { message: "nothing stored" });
    const nearly = await moveFirst(ago(23.9 * HOUR));
    const tooSoon = await send(stranger, { p_problem: "Too soon" });
    check("The limit still counts one sent just under 24 hours ago", !nearly && tooSoon.error?.code === "54000", nearly?.message ?? say(tooSoon.error));
    const past = await moveFirst(ago(24.1 * HOUR));
    const again = await send(stranger, { p_problem: "Next day" });
    const straightAfter = await send(stranger, { p_problem: "One more" });
    check(
      "...but not one sent over 24 hours ago, so they can send one more, and only one",
      !past && !again.error && straightAfter.error?.code === "54000",
      past?.message ?? `${say(again.error)}; ${say(straightAfter.error)}`,
    );
  }
  {
    const moved = await admin.from("feedback").update({ sent_at: ago(400 * DAY) }).eq("user_id", sam.id).select("id");
    const answer = await hasSent(sam);
    check("has_sent_feedback() stays true however long ago they sent it", moved.data?.length === 5 && answer === true, moved.error?.message ?? String(answer));
  }

  // --- The latest 500, and accounts that go ------------------------------------------------------
  if (IS_LIVE) {
    console.log("  (The 500-response check is skipped on the live database: it adds hundreds of responses.)");
    return;
  }
  const many = await createTestPerson("FeedbackMany", { logIn: false });
  {
    const earlier = await summary();
    const rows = Array.from({ length: 505 }, (_, index) => ({ user_id: many.id, enjoyment: 5, sent_at: ago(index * 10) }));
    const { data: inserted, error } = await admin.from("feedback").insert(rows).select("id, sent_at");
    const newestFirst = (inserted ?? []).sort((one, other) => Date.parse(other.sent_at) - Date.parse(one.sent_at)).map((row) => row.id);
    const latest = await list();
    const later = await summary();
    const listed = new Set(latest?.map((row) => row.id));
    const oldestListed = newestFirst.slice(-5).filter((id) => listed.has(id)).length;
    check(
      "admin_feedback() gives only the latest 500 responses: the newest of 505, and none of the 5 oldest",
      !error &&
        newestFirst.length === 505 &&
        latest?.length === 500 &&
        latest.every((row, index) => index === 0 || Date.parse(row.sent_at) <= Date.parse(latest[index - 1].sent_at)) &&
        listed.has(newestFirst[0]) &&
        oldestListed === 0,
      error ? say(error) : `${latest?.length} rows, ${listed.has(newestFirst[0]) ? "with" : "without"} the newest, and ${oldestListed} of the 5 oldest`,
    );
    check(
      "...while the summary covers every one",
      earlier !== null && later !== null && later.responses - earlier.responses === 505 && later.enjoyment_count - earlier.enjoyment_count === 505,
      JSON.stringify({ earlier, later }),
    );
  }
  {
    const held = (await storedBy(many))?.length;
    await deletePerson(many);
    const left = (await storedBy(many))?.length;
    check("Deleting an account deletes its feedback", held === 505 && left === 0, `${held} before, ${left} after`);
  }
}

async function mixLikes(seeing) {
  console.log("\nMidweek Mix likes");
  try {
    await mixLikesChecks(seeing);
  } catch (error) {
    check("The Midweek Mix likes checks ran to the end", false, error.message);
  }
}

async function mixLikesChecks({ sam, friend, groupMate: mate, stranger }) {
  const WEEK = 7 * DAY;
  const MINUTE = 60 * 1000;
  const iso = (time) => new Date(time).toISOString();
  const text = (label) => `${TEST_PROMPT_PREFIX} ${runId} likes ${label}`;
  const sameIds = (one, other) => JSON.stringify([...one].sort()) === JSON.stringify([...other].sort());
  // Turned away by the rules, rather than because the table or column doesn't exist.
  const NOT_THERE = ["PGRST202", "PGRST204", "PGRST205", "42P01", "42703", "42883"];
  const refused = (error) => Boolean(error) && !NOT_THERE.includes(error.code);
  const why = (error) => (error ? `${error.code}: ${error.message}` : "no error");

  // Free Tuesdays from 1990 to 1995, in order, from a random one on.
  const { data: usedDates } = await admin.from("mix_prompts").select("opens_on");
  const used = new Set((usedDates ?? []).map((row) => row.opens_on));
  const freeTuesdays = Array.from({ length: 300 }, (_, week) => iso(Date.UTC(1990, 0, 2) + week * WEEK).slice(0, 10)).filter(
    (date) => !used.has(date),
  );
  freeTuesdays.splice(0, randomBytes(2).readUInt16BE() % (freeTuesdays.length - 20));
  const nextTuesday = () => freeTuesdays.shift();

  // An open prompt, opened on its own Tuesday long ago and closing tomorrow.
  const addOpenPrompt = async (label) => {
    const date = nextTuesday();
    const { data, error } = await admin
      .from("mix_prompts")
      .insert({ opens_on: date, prompt: text(label), opens_at: iso(Date.parse(`${date}T00:00:00+10:00`)), closes_at: iso(serverNow() + DAY) })
      .select("id")
      .maybeSingle();
    if (data) createdPromptIds.push(data.id);
    if (error || !data) throw new Error(`Couldn't add a test prompt: ${why(error)}`);
    return data.id;
  };
  const closePrompt = async (id) => {
    const { error } = await admin.from("mix_prompts").update({ closes_at: iso(serverNow() - MINUTE) }).eq("id", id);
    if (error) throw new Error(`Couldn't close a test prompt: ${why(error)}`);
  };
  const song = (trackId) => ({
    spotify_track_id: trackId,
    track_name: "Mix likes song",
    artist_name: "Mix likes artist",
    album_name: "Mix likes album",
    album_art_url: "https://i.scdn.co/image/mixlikes",
    spotify_url: `https://open.spotify.com/track/${trackId}`,
    preview_url: "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/mixlikes.m4a",
    album_colour: "#3a86ff",
    music: { v: 2, title: "Mix likes song", explicit: false },
  });
  const answer = async (person, promptId) => {
    const { data, error } = await person.client
      .from("mix_answers")
      .insert({ prompt_id: promptId, ...song(`MixLikes${runId}${person.label}`) })
      .select("id")
      .maybeSingle();
    if (error || !data) throw new Error(`${person.label} couldn't answer a test prompt: ${why(error)}`);
    return data.id;
  };

  // Liking, as a person (never asking for the row back, as not being allowed
  // to read it would look like a refusal).
  const like = async (person, answerId, extra = {}) =>
    (await person.client.from("mix_likes").insert({ answer_id: answerId, user_id: person.id, ...extra })).error;
  // What's really stored, read as the server (null if it can't be read).
  const storedLikes = async (filters) => {
    let query = admin.from("mix_likes").select("answer_id, user_id, created_at");
    for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
    const { data, error } = await query;
    return error ? null : data;
  };
  const likesBy = (person, answerId) => storedLikes({ answer_id: answerId, user_id: person.id });
  const countIs = (rows, count) => Array.isArray(rows) && rows.length === count;
  // Whose likes on an answer a person can read (null if the table can't be read).
  const likersSeenBy = async (client, answerId) => {
    const { data, error } = await client.from("mix_likes").select("user_id").eq("answer_id", answerId);
    return error ? null : data.map((row) => row.user_id);
  };
  const seesExactly = async (person, answerId, likers) => {
    const seen = await likersSeenBy(person.client, answerId);
    return { ok: Array.isArray(seen) && sameIds(seen, likers.map((liker) => liker.id)), seen };
  };

  // --- Setting up ------------------------------------------------------------------------
  const fan = await createTestPerson("MixLikeFan");
  const both = await createTestPerson("MixLikeBoth");
  await addFriend(fan, sam.code);
  await addFriend(both, sam.code);
  await addFriend(both, friend.code);
  const open = await addOpenPrompt("open");
  const samsAnswer = await answer(sam, open);

  // --- Before you answer (while it's open) ----------------------------------------------------
  // (Each like is taken away again, so the checks below start from none.)
  for (const [who, person] of [
    ["A friend", friend],
    ["A group-mate", mate],
  ]) {
    const error = await like(person, samsAnswer);
    check(`${who} who hasn't answered an open prompt can like Sam's answer to it`, !error && countIs(await likesBy(person, samsAnswer), 1), why(error));
    const { ok, seen } = await seesExactly(person, samsAnswer, [person]);
    check(`...and sees their like on it (${who.toLowerCase()})`, ok, JSON.stringify(seen));
    const before = await likesBy(person, samsAnswer);
    const { error: unlikeError } = await person.client.from("mix_likes").delete().eq("answer_id", samsAnswer).eq("user_id", person.id);
    check(
      `...and can take it away again (${who.toLowerCase()})`,
      !unlikeError && countIs(before, 1) && countIs(await likesBy(person, samsAnswer), 0),
      why(unlikeError),
    );
  }
  {
    const error = await like(stranger, samsAnswer);
    check(
      "A stranger who hasn't answered an open prompt can't like Sam's answer to it",
      refused(error) && countIs(await likesBy(stranger, samsAnswer), 0),
      why(error),
    );
  }
  // An answer to a prompt that hasn't opened (opened for a moment so that Sam
  // and the friend can answer it, then not open again).
  {
    const later = await addOpenPrompt("not opened");
    const samsLater = await answer(sam, later);
    await answer(friend, later);
    const { error: moveError } = await admin
      .from("mix_prompts")
      .update({ opens_at: "2090-01-02T14:00:00Z", closes_at: "2090-01-05T13:59:59Z" })
      .eq("id", later);
    if (moveError) throw new Error(`Couldn't move a test prompt to 2090: ${why(moveError)}`);
    const errors = [await like(friend, samsLater), await like(mate, samsLater)];
    check(
      "Nobody can like an answer to a prompt that hasn't opened, not even a friend who answered it too",
      errors.every(refused) && countIs(await storedLikes({ answer_id: samsLater }), 0),
      errors.map(why).join("; "),
    );
  }

  // Everyone but the stranger's connection and "both" answers.
  const friendsAnswer = await answer(friend, open);
  const matesAnswer = await answer(mate, open);
  const fansAnswer = await answer(fan, open);
  const strangersAnswer = await answer(stranger, open);

  // --- Liking ------------------------------------------------------------------------------
  for (const [who, person] of [
    ["A friend", friend],
    ["A group-mate", mate],
  ]) {
    const error = await like(person, samsAnswer);
    const rows = await likesBy(person, samsAnswer);
    check(
      `${who} who has answered can like Sam's answer, as themselves`,
      !error && countIs(rows, 1) && rows[0].user_id === person.id && rows[0].answer_id === samsAnswer,
      why(error),
    );
    check(
      `...and the like gets its own time (${who.toLowerCase()})`,
      countIs(rows, 1) && Math.abs(Date.parse(rows[0].created_at) - serverNow()) < 5 * MINUTE,
      JSON.stringify(rows),
    );
  }
  {
    const error = await like(fan, samsAnswer);
    check("Another friend (the fan) can like Sam's answer", !error && countIs(await likesBy(fan, samsAnswer), 1), why(error));
  }
  {
    const error = await like(sam, friendsAnswer, { created_at: "2001-01-01T00:00:00Z" });
    check(
      "A like can't name its own time",
      refused(error) && countIs(await likesBy(sam, friendsAnswer), 0),
      why(error),
    );
  }
  {
    const errors = [await like(sam, friendsAnswer), await like(sam, matesAnswer), await like(sam, fansAnswer)];
    check(
      "Sam can like a friend's and a group-mate's answers",
      errors.every((error) => !error) &&
        countIs(await likesBy(sam, friendsAnswer), 1) &&
        countIs(await likesBy(sam, matesAnswer), 1) &&
        countIs(await likesBy(sam, fansAnswer), 1),
      why(errors.find(Boolean)),
    );
  }
  {
    const error = await like(friend, samsAnswer);
    check(
      "Liking again never makes a second like",
      countIs(await likesBy(friend, samsAnswer), 1),
      `${why(error)}; ${(await likesBy(friend, samsAnswer))?.length} stored`,
    );
  }
  {
    const error = await like(sam, samsAnswer);
    check("Nobody can like their own answer", refused(error) && countIs(await likesBy(sam, samsAnswer), 0), why(error));
  }
  {
    const error = await like(stranger, samsAnswer);
    check(
      "A stranger who has answered still can't like Sam's answer",
      refused(error) && countIs(await likesBy(stranger, samsAnswer), 0),
      why(error),
    );
  }
  {
    const error = await like(sam, strangersAnswer);
    check(
      "Sam can't like a stranger's answer",
      refused(error) && countIs(await likesBy(sam, strangersAnswer), 0),
      why(error),
    );
  }
  {
    const error = await like(mate, friendsAnswer);
    check(
      "Sam's group-mate can't like the answer of Sam's friend (they aren't connected)",
      refused(error) && countIs(await likesBy(mate, friendsAnswer), 0),
      why(error),
    );
  }
  {
    const error = await like(both, samsAnswer);
    const liked = await likesBy(both, samsAnswer);
    check("Another friend, connected to a liker, can like it without having answered", !error && countIs(liked, 1), why(error));
    // Taken away again, so the checks below know who likes it.
    await both.client.from("mix_likes").delete().eq("answer_id", samsAnswer).eq("user_id", both.id);
  }
  {
    const error = await like(friend, matesAnswer, { user_id: stranger.id });
    const otherError = await like(mate, samsAnswer, { user_id: both.id });
    check(
      "Nobody can like as someone else",
      refused(error) &&
        refused(otherError) &&
        countIs(await likesBy(stranger, matesAnswer), 0) &&
        countIs(await likesBy(both, samsAnswer), 0),
      `${why(error)}; ${why(otherError)}`,
    );
  }
  {
    const { error } = await loggedOut.from("mix_likes").insert({ answer_id: friendsAnswer, user_id: friend.id });
    check("Logged-out visitors can't like anything", refused(error) && countIs(await likesBy(friend, friendsAnswer), 0), why(error));
  }

  // The fan unfriends Sam, after liking.
  {
    const { error } = await fan.client.rpc("remove_friend", { p_friend_id: sam.id });
    check("(Set-up) The fan unfriends Sam", !error && !(await areFriends(sam.id, fan.id)), why(error));
  }

  // --- Seeing likes, while it's open ----------------------------------------------------------
  {
    const { ok, seen } = await seesExactly(sam, samsAnswer, [friend, mate, fan]);
    check(
      "Sam sees every like on their own answer, even from the fan who has since unfriended them",
      ok,
      JSON.stringify(seen),
    );
  }
  {
    const { ok, seen } = await seesExactly(friend, samsAnswer, [friend, mate, fan]);
    check("Sam's friend sees every like on Sam's answer too (the others aren't their people)", ok, JSON.stringify(seen));
  }
  {
    const { ok, seen } = await seesExactly(mate, samsAnswer, [friend, mate, fan]);
    check("...and so does Sam's group-mate", ok, JSON.stringify(seen));
  }
  {
    const { ok, seen } = await seesExactly(friend, friendsAnswer, [sam]);
    const mates = await seesExactly(mate, matesAnswer, [sam]);
    check(
      "A friend and a group-mate see Sam's like on their own answers",
      ok && mates.ok,
      JSON.stringify({ friend: seen, mate: mates.seen }),
    );
  }
  {
    const { ok, seen } = await seesExactly(both, samsAnswer, [friend, mate, fan]);
    check(
      "...and another friend of Sam who hasn't answered the open prompt",
      ok,
      JSON.stringify(seen),
    );
  }
  {
    const { ok, seen } = await seesExactly(friend, matesAnswer, []);
    check(
      "Sam's friend doesn't see Sam's like on an answer they can't read (the group-mate's)",
      ok,
      JSON.stringify(seen),
    );
  }
  {
    const onSams = await seesExactly(stranger, samsAnswer, []);
    const onFriends = await seesExactly(stranger, friendsAnswer, []);
    check(
      "A stranger, even one who answered, sees no likes on Sam's or the friend's answers",
      onSams.ok && onFriends.ok,
      JSON.stringify({ sams: onSams.seen, friends: onFriends.seen }),
    );
  }
  {
    const { data, error } = await loggedOut.from("mix_likes").select("user_id").eq("answer_id", samsAnswer);
    const stored = await storedLikes({ answer_id: samsAnswer });
    check(
      "Logged-out visitors see no likes",
      countIs(stored, 3) && (refused(error) || (!error && data.length === 0)),
      error ? why(error) : `${data.length} seen`,
    );
  }

  // --- Likes can't be changed ------------------------------------------------------------
  {
    const before = await likesBy(friend, samsAnswer);
    for (const changes of [{ created_at: "2001-01-01T00:00:00Z" }, { user_id: mate.id }, { answer_id: matesAnswer }]) {
      await friend.client.from("mix_likes").update(changes).eq("answer_id", samsAnswer).eq("user_id", friend.id);
    }
    const after = await likesBy(friend, samsAnswer);
    check(
      "Nobody can change a like, their own included",
      countIs(before, 1) && JSON.stringify(after) === JSON.stringify(before) && countIs(await likesBy(friend, matesAnswer), 0),
      JSON.stringify(after),
    );
  }

  // --- Unliking ------------------------------------------------------------------------------
  {
    await mate.client.from("mix_likes").delete().eq("answer_id", samsAnswer).eq("user_id", friend.id);
    await sam.client.from("mix_likes").delete().eq("answer_id", samsAnswer).eq("user_id", friend.id);
    await stranger.client.from("mix_likes").delete().eq("answer_id", samsAnswer).eq("user_id", friend.id);
    await loggedOut.from("mix_likes").delete().eq("answer_id", samsAnswer).eq("user_id", friend.id);
    check(
      "Nobody can take away someone else's like, not even the answer's owner",
      countIs(await likesBy(friend, samsAnswer), 1),
      JSON.stringify(await likesBy(friend, samsAnswer)),
    );
  }
  {
    const { error } = await friend.client.from("mix_likes").delete().eq("answer_id", samsAnswer).eq("user_id", friend.id);
    check(
      "People can take away their own like",
      !error && countIs(await likesBy(friend, samsAnswer), 0) && countIs(await likesBy(mate, samsAnswer), 1),
      why(error),
    );
    const again = await friend.client.from("mix_likes").delete().eq("answer_id", samsAnswer).eq("user_id", friend.id);
    check("...and taking away a like that isn't there is harmless", !again.error, why(again.error));
  }

  // --- Once the prompt has closed ------------------------------------------------------------
  await closePrompt(open);
  {
    const error = await like(friend, samsAnswer);
    check(
      "Likes are still possible on a closed prompt's answers",
      !error && countIs(await likesBy(friend, samsAnswer), 1),
      why(error),
    );
  }
  {
    const { ok, seen } = await seesExactly(both, samsAnswer, [friend, mate, fan]);
    check(
      "Once it's closed, a friend who never answered still sees every like on Sam's answer",
      ok,
      JSON.stringify(seen),
    );
  }
  {
    const error = await like(both, samsAnswer);
    check(
      "...and can still like it",
      !error && countIs(await likesBy(both, samsAnswer), 1),
      why(error),
    );
  }
  {
    const error = await like(stranger, samsAnswer);
    const { ok, seen } = await seesExactly(stranger, samsAnswer, []);
    check(
      "A stranger still can't like or see likes on Sam's answer once it's closed",
      refused(error) && countIs(await likesBy(stranger, samsAnswer), 0) && ok,
      `${why(error)}; ${JSON.stringify(seen)}`,
    );
  }
  {
    const { ok, seen } = await seesExactly(mate, samsAnswer, [friend, mate, fan, both]);
    check("Sam's group-mate still sees every like once it's closed", ok, JSON.stringify(seen));
  }
  {
    const error = await like(sam, samsAnswer);
    check("Nobody can like their own answer once it's closed either", refused(error), why(error));
  }

  // --- An account (and its answer) going takes its likes with it -------------------------------
  {
    const before = [await likesBy(fan, samsAnswer), await storedLikes({ answer_id: fansAnswer })];
    await deletePerson(fan);
    const after = [await storedLikes({ user_id: fan.id }), await storedLikes({ answer_id: fansAnswer })];
    check(
      "Deleting an account deletes its likes, and the likes on its answers",
      countIs(before[0], 1) && countIs(before[1], 1) && countIs(after[0], 0) && countIs(after[1], 0),
      JSON.stringify({ before: before.map((rows) => rows?.length), after: after.map((rows) => rows?.length) }),
    );
  }
}

// Sign-up: the app's server connects each new account using the code it
// signed up with.
async function signUpCodes(inviter) {
  console.log("\nSign-up codes");
  const { error: notAllowed } = await inviter.client.rpc("connect_new_account", {
    p_user_id: inviter.id,
    p_code: inviter.code,
  });
  check("Signed-in people can't use the sign-up connector themselves", Boolean(notAllowed));

  const viaFriend = await createTestPerson("SignupFriend");
  {
    const { data, error } = await admin.rpc("connect_new_account", {
      p_user_id: viaFriend.id,
      p_code: inviter.code.toLowerCase(),
    });
    check(
      "Signing up with someone's personal code makes you their friend",
      !error && data?.[0]?.kind === "person" && data[0].target_id === inviter.id &&
        (await areFriends(viaFriend.id, inviter.id)),
      error?.message,
    );
  }

  const { data: groupId } = await inviter.client.rpc("create_group", { p_name: `${TEST_GROUP_PREFIX} ${runId} Signup` });
  const viaGroup = await createTestPerson("SignupGroup");
  {
    const { data, error } = await admin.rpc("connect_new_account", {
      p_user_id: viaGroup.id,
      p_code: (await groupRow(groupId)).invite_code,
    });
    check(
      "Signing up with a group's code puts you in the group",
      !error && data?.[0]?.kind === "group" && data[0].target_id === groupId && (await isMember(groupId, viaGroup.id)),
      error?.message,
    );
    check("...and not anyone's friend", (await friendsOf(viaGroup.id)).length === 0);
  }

  const wrongCode = await createTestPerson("SignupWrong");
  {
    const { data, error } = await admin.rpc("connect_new_account", {
      p_user_id: wrongCode.id,
      p_code: "ZZZZZZZZ",
    });
    const { data: groups } = await admin.from("group_members").select("group_id").eq("user_id", wrongCode.id);
    check(
      "A wrong sign-up code connects you to nobody",
      !error && data?.length === 0 && (await friendsOf(wrongCode.id)).length === 0 && groups?.length === 0,
      error?.message,
    );
  }
}

// Only Radia's server and Google create accounts: the "before user created"
// auth hook (public.before_user_created) allows Google sign-ups and accounts
// marked as made by the server, and refuses everything else. Also the name a
// Google account's profile starts with (handle_new_user).
async function whoCreatesAccounts(someone) {
  console.log("\nWho can create accounts (Google login)");
  const REFUSED = { error: { http_code: 403, message: "Sign-ups go through the Radia app." } };
  const event = (appMetadata) => ({
    event: {
      user_id: randomUUID(),
      user: {
        id: randomUUID(),
        email: `${TEST_EMAIL_PREFIX}${runId}-hook@${TEST_EMAIL_DOMAIN}`,
        app_metadata: appMetadata,
        user_metadata: {},
      },
    },
  });
  const decide = (client, appMetadata) => client.rpc("before_user_created", event(appMetadata));

  {
    const { data, error } = await decide(admin, { provider: "google", providers: ["google"] });
    check("The hook allows a Google sign-up", !error && isDeepStrictEqual(data, {}), error?.message ?? JSON.stringify(data));
  }
  {
    const { data, error } = await decide(admin, { provider: "email", providers: ["email"], created_by: "radia-server" });
    check(
      "The hook allows an account marked as made by Radia's server",
      !error && isDeepStrictEqual(data, {}),
      error?.message ?? JSON.stringify(data),
    );
  }
  for (const [description, appMetadata] of [
    ["an email sign-up without the server's mark", { provider: "email", providers: ["email"] }],
    ["an email sign-up with some other mark", { provider: "email", providers: ["email"], created_by: "someone-else" }],
    ["an anonymous login", { provider: "anonymous", providers: ["anonymous"] }],
    ["a GitHub sign-up", { provider: "github", providers: ["github"] }],
  ]) {
    const { data, error } = await decide(admin, appMetadata);
    check(
      `The hook refuses ${description}, with a 403`,
      !error && isDeepStrictEqual(data, REFUSED),
      error?.message ?? JSON.stringify(data),
    );
  }
  {
    const { error: anonError } = await decide(loggedOut, { provider: "google", providers: ["google"] });
    const { error: signedInError } = await decide(someone.client, { provider: "google", providers: ["google"] });
    check("Logged-out visitors can't call the hook", Boolean(anonError), "it answered");
    check("Signed-in people can't call the hook", Boolean(signedInError), "it answered");
  }

  // An email sign-up with the public key: refused by the hook.
  {
    const email = `${TEST_EMAIL_PREFIX}${runId}-publicsignup@${TEST_EMAIL_DOMAIN}`;
    const { data, error } = await loggedOut.auth.signUp({ email, password: randomBytes(24).toString("base64url") });
    if (data?.user?.id) createdUserIds.push(data.user.id);
    check(
      "An email sign-up with the public key is refused by the hook",
      Boolean(error) && !data?.user && (error?.message ?? "").includes("Sign-ups go through the Radia app."),
      error?.message ?? "it made an account",
    );
  }

  // A server sign-up, marked as the app's signUp marks it, still works.
  {
    const email = `${TEST_EMAIL_PREFIX}${runId}-serversignup@${TEST_EMAIL_DOMAIN}`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: randomBytes(24).toString("base64url"),
      email_confirm: true,
      user_metadata: { display_name: `Test ServerSignup ${runId}` },
      app_metadata: { created_by: "radia-server" },
    });
    if (data?.user?.id) createdUserIds.push(data.user.id);
    check("A server sign-up with the mark still makes an account", !error && Boolean(data?.user), error?.message);
    if (data?.user) {
      check("...with the name it was given", (await actualName(data.user.id)) === `Test ServerSignup ${runId}`);
    }
  }

  // A new account with Google's full_name and no display_name: its profile
  // gets that name, trimmed and cut to 30 characters.
  {
    const email = `${TEST_EMAIL_PREFIX}${runId}-googlename@${TEST_EMAIL_DOMAIN}`;
    const fullName = `  ${runId}${"G".repeat(35)}  `;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: randomBytes(24).toString("base64url"),
      email_confirm: true,
      user_metadata: { full_name: fullName, name: "Not this one" },
      app_metadata: { created_by: "radia-server" },
    });
    if (data?.user?.id) createdUserIds.push(data.user.id);
    const name = data?.user ? await actualName(data.user.id) : null;
    check(
      "A new account with only Google's full name gets that name on its profile, trimmed and cut to 30",
      !error && name === `${runId}${"G".repeat(24)}`,
      error?.message ?? `got ${JSON.stringify(name)}`,
    );
  }
  {
    const email = `${TEST_EMAIL_PREFIX}${runId}-googleshort@${TEST_EMAIL_DOMAIN}`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: randomBytes(24).toString("base64url"),
      email_confirm: true,
      user_metadata: { name: ` Test Google Name ${runId} ` },
      app_metadata: { created_by: "radia-server" },
    });
    if (data?.user?.id) createdUserIds.push(data.user.id);
    const name = data?.user ? await actualName(data.user.id) : null;
    check(
      "A new account with only Google's name gets that name, trimmed",
      !error && name === `Test Google Name ${runId}`,
      error?.message ?? `got ${JSON.stringify(name)}`,
    );
  }
}

// Resetting a forgotten password: password_reset_allowed(p_email) says
// whether an address belongs to an account that may reset its password (an
// email login, not linked to Google). It reveals whether an address has an
// account, so only the server's secret key may call it, and it answers only
// true or false.
async function passwordResets(someone) {
  console.log("\nResetting a forgotten password (password_reset_allowed)");
  const emailOf = (label) => `${TEST_EMAIL_PREFIX}${runId}-${label.toLowerCase()}@${TEST_EMAIL_DOMAIN}`;
  const allowed = (client, email) => client.rpc("password_reset_allowed", { p_email: email });

  await createTestPerson("ResetEmail", { logIn: false });
  const linked = await createTestPerson("ResetLinked", { logIn: false });
  await admin.auth.admin.updateUserById(linked.id, {
    app_metadata: { provider: "email", providers: ["email", "google"], google_linked: true },
  });
  await createGooglePerson("ResetGoogle", `Test ResetGoogle ${runId}`, { logIn: false });

  {
    const { data, error } = await allowed(loggedOut, emailOf("ResetEmail"));
    check("Logged-out visitors can't call password_reset_allowed", Boolean(error) && data === null, JSON.stringify(data));
  }
  {
    const { data, error } = await allowed(someone.client, emailOf("ResetEmail"));
    check("Signed-in people can't call password_reset_allowed", Boolean(error) && data === null, JSON.stringify(data));
  }
  {
    const { data, error } = await allowed(admin, emailOf("ResetEmail"));
    check("With the secret key, it's true for an email account", !error && data === true, error?.message ?? JSON.stringify(data));
  }
  {
    const { data, error } = await allowed(admin, emailOf("ResetEmail").toUpperCase());
    check("...ignoring the case of the address", !error && data === true, error?.message ?? JSON.stringify(data));
  }
  {
    const { data, error } = await allowed(admin, emailOf("ResetNobody"));
    check("It's false for an address with no account", !error && data === false, error?.message ?? JSON.stringify(data));
  }
  {
    const { data, error } = await allowed(admin, emailOf("ResetLinked"));
    check("It's false for an email account marked google_linked", !error && data === false, error?.message ?? JSON.stringify(data));
  }
  {
    const { data, error } = await allowed(admin, emailOf("ResetGoogle"));
    check("It's false for a Google-only account", !error && data === false, error?.message ?? JSON.stringify(data));
  }
  check("It answers only true or false, never the account", typeof (await allowed(admin, emailOf("ResetEmail"))).data === "boolean");
}

// Stage 5: finding people by name, and friend requests. Everyone here has a
// name unique to this run, so the searches find only them.
async function findingFriends() {
  console.log("\nFinding friends by name, and friend requests");
  const sender = await createTestPerson("Sender", { name: `Sender ${runId}` });
  const robin = await createTestPerson("Robin", { name: `Robin Fairweather ${runId}` });
  const jo = await createTestPerson("Jo", { name: `Fairweather ${runId} Jo` });
  const taylor = await createTestPerson("Taylor", { name: `Taylor ${runId}` });

  const search = async (person, query) => {
    const { data, error } = await person.client.rpc("search_people", { p_query: query });
    if (error) throw new Error(`Search failed: ${error.message}`);
    return data;
  };
  const ask = (from, to) => from.client.rpc("send_friend_request", { p_person_id: to.id });
  const answer = (person, verb, other) => person.client.rpc(`${verb}_friend_request`, { p_person_id: other.id });
  const waitingFor = async (person) => {
    const { data, error } = await person.client.rpc("my_friend_requests");
    if (error) throw new Error(`Listing requests failed: ${error.message}`);
    return data;
  };
  // Requests between two people, either way, read as the server.
  const requestsBetween = async (one, other) => {
    const { data } = await admin
      .from("friend_requests")
      .select("from_id")
      .or(`and(from_id.eq.${one.id},to_id.eq.${other.id}),and(from_id.eq.${other.id},to_id.eq.${one.id})`);
    return (data ?? []).length;
  };

  {
    const found = await search(sender, `fairweather ${runId}`);
    check(
      "Anyone signed in can find people by part of their name, even strangers",
      found.length === 2 &&
        found.some(
          (row) =>
            row.person_id === robin.id &&
            row.person_name === `Robin Fairweather ${runId}` &&
            row.relation === "none" &&
            row.connected === false,
        ),
      JSON.stringify(found.map((row) => [row.person_name, row.relation, row.connected])),
    );
    check("Names that start with what was typed come first", found[0]?.person_id === jo.id && found[1]?.person_id === robin.id);
    check(
      "Search shows only a name, a photo and how you're linked",
      found.every((row) => Object.keys(row).sort().join() === "connected,person_id,person_name,person_photo,relation"),
      Object.keys(found[0] ?? {}).join(),
    );
  }
  check("Capitals don't matter", (await search(sender, `ROBIN FAIRWEATHER ${runId.toUpperCase()}`)).length === 1);
  check(
    "Search needs at least 2 letters",
    (await search(sender, "r")).length === 0 && (await search(sender, "  r  ")).length === 0,
  );
  check(
    "% and _ are plain letters, not wildcards",
    (await search(sender, "%%")).length === 0 && (await search(sender, "__")).length === 0,
  );
  check("You don't find yourself", (await search(robin, `robin fairweather ${runId}`)).length === 0);
  check("At most 10 people are shown", (await search(sender, "test")).length === 10);
  {
    const { error } = await loggedOut.rpc("search_people", { p_query: "test" });
    check("Logged-out visitors can't search", Boolean(error));
  }

  {
    const { data, error } = await ask(sender, robin);
    check(
      "Anyone can send a friend request to someone they've found",
      !error && data === "sent" && (await requestsBetween(sender, robin)) === 1,
      error?.message ?? data,
    );
  }
  {
    const { data } = await ask(sender, robin);
    check("Sending it again changes nothing", data === "sent" && (await requestsBetween(sender, robin)) === 1, data);
  }
  {
    const waiting = await waitingFor(robin);
    check(
      "The other person sees the request, with the sender's name",
      waiting.length === 1 &&
        waiting[0].person_id === sender.id &&
        waiting[0].person_name === `Sender ${runId}` &&
        waiting[0].connected === false,
      JSON.stringify(waiting),
    );
  }
  {
    const fromSender = await search(sender, `robin fairweather ${runId}`);
    const fromRobin = await search(robin, `sender ${runId}`);
    check(
      "Search shows the request on both sides",
      fromSender[0]?.relation === "sent" && fromRobin[0]?.relation === "received",
    );
  }
  {
    const { data: rows } = await jo.client.from("friend_requests").select("from_id");
    check("Nobody else can see it", rows?.length === 0 && (await waitingFor(jo)).length === 0);
  }
  // A revealed pick for the sender (the server adds it, as people can't backdate picks).
  const { data: senderPick, error: senderPickError } = await admin
    .from("picks")
    .insert({ ...testPick(new Date(serverNow() - DAY)), user_id: sender.id })
    .select("id")
    .single();
  if (senderPickError) throw new Error(`Couldn't add a revealed test pick: ${senderPickError.message}`);
  check(
    "While it's waiting, they still can't see each other's profiles or songs",
    !(await canSee(robin.client, senderPick.id)) &&
      !(await canSeeProfile(robin.client, sender.id)) &&
      !(await canSeeProfile(sender.client, robin.id)),
  );
  {
    const own = await jo.client.from("friend_requests").insert({ from_id: jo.id, to_id: robin.id });
    const forged = await jo.client.from("friend_requests").insert({ from_id: sender.id, to_id: jo.id });
    check(
      "Nobody can add requests directly, in their own name or anyone else's",
      Boolean(own.error) && Boolean(forged.error) &&
        (await requestsBetween(jo, robin)) === 0 && (await requestsBetween(sender, jo)) === 0,
    );
  }
  {
    await robin.client.from("friend_requests").delete().eq("from_id", sender.id);
    await robin.client.from("friend_requests").update({ from_id: jo.id }).eq("from_id", sender.id);
    check("Nobody can change or remove requests directly", (await requestsBetween(sender, robin)) === 1);
  }
  {
    const { data } = await answer(sender, "accept", robin);
    check("The sender can't accept their own request", data === "sent" && !(await areFriends(sender.id, robin.id)), data);
  }
  {
    const { error } = await ask(sender, sender);
    check("Nobody can send themselves a request", Boolean(error));
  }
  {
    const { error } = await sender.client.rpc("send_friend_request", { p_person_id: randomUUID() });
    check("A request to someone who doesn't exist is refused", Boolean(error));
  }

  {
    const { data, error } = await answer(robin, "decline", sender);
    check(
      "Declining removes the request, and they stay strangers",
      !error && data === "none" && (await requestsBetween(sender, robin)) === 0 && !(await areFriends(sender.id, robin.id)),
      error?.message ?? data,
    );
  }
  {
    await ask(sender, robin);
    const { data, error } = await answer(sender, "cancel", robin);
    check(
      "The sender can take back a request",
      !error && data === "none" && (await waitingFor(robin)).length === 0,
      error?.message ?? data,
    );
  }
  {
    await ask(sender, robin);
    const { data, error } = await answer(robin, "accept", sender);
    check(
      "Accepting makes them friends, both ways, and the request goes",
      !error && data === "friend" && (await areFriends(sender.id, robin.id)) && (await requestsBetween(sender, robin)) === 0,
      error?.message ?? data,
    );
  }
  {
    const { data: upcoming } = await sender.client
      .from("picks")
      .insert(testPick(new Date(serverNow() + 6 * DAY)))
      .select("id")
      .single();
    check(
      "Now they see each other's revealed songs (but still not next week's)",
      (await canSee(robin.client, senderPick.id)) && Boolean(upcoming) && !(await canSee(robin.client, upcoming.id)),
    );
  }
  {
    const { data } = await ask(sender, robin);
    check("Asking a friend just says you're friends already", data === "friend" && (await requestsBetween(sender, robin)) === 0, data);
  }
  {
    await ask(jo, robin);
    const { data } = await ask(robin, jo);
    check(
      "If two people ask each other, they become friends straight away",
      data === "friend" && (await areFriends(jo.id, robin.id)) && (await requestsBetween(jo, robin)) === 0,
      data,
    );
  }
  {
    await ask(sender, jo);
    const { data } = await addFriend(jo, sender.code);
    check(
      "Becoming friends with a code clears any waiting request",
      data?.[0]?.status === "added" && (await requestsBetween(sender, jo)) === 0,
      data?.[0]?.status,
    );
  }
  {
    await ask(taylor, sender);
    await answer(taylor, "cancel", sender);
    const { data } = await answer(sender, "accept", taylor);
    check(
      "Accepting a request that was taken back does nothing",
      data === "none" && !(await areFriends(sender.id, taylor.id)),
      data,
    );
  }
  {
    const { data: groupId } = await taylor.client.rpc("create_group", { p_name: `${TEST_GROUP_PREFIX} ${runId} Requests` });
    await joinGroup(sender, (await groupRow(groupId)).invite_code);
    const found = await search(sender, `taylor ${runId}`);
    await ask(sender, taylor);
    const waiting = await waitingFor(taylor);
    const { data } = await answer(taylor, "accept", sender);
    check(
      "Group-mates show as connected, and can send each other requests",
      found[0]?.connected === true && found[0]?.relation === "none" && waiting[0]?.connected === true && data === "friend",
      JSON.stringify({ found: found[0], waiting: waiting[0], data }),
    );
  }
  {
    const leaver = await createTestPerson("Leaver", { name: `Leaver ${runId}` });
    await ask(leaver, robin);
    await deletePerson(leaver);
    check("A request goes when the sender's account is deleted", (await waitingFor(robin)).length === 0);
  }
  {
    const attempts = await Promise.all([
      loggedOut.rpc("send_friend_request", { p_person_id: robin.id }),
      loggedOut.rpc("accept_friend_request", { p_person_id: robin.id }),
      loggedOut.rpc("decline_friend_request", { p_person_id: robin.id }),
      loggedOut.rpc("cancel_friend_request", { p_person_id: robin.id }),
      loggedOut.rpc("my_friend_requests"),
    ]);
    check("Logged-out visitors can't send, answer or list requests", attempts.every(({ error }) => Boolean(error)));
  }
}

// Stage 6: devices with notifications on, the switches, and the keys.
// Streaks: how many revealed weeks in a row someone has picked, counted by
// the database from the picks the caller can see. A pick for the upcoming
// reveal never counts, and strangers get no streak at all.
async function streaks() {
  console.log("\nStreaks");
  const WEEK = 7 * DAY;
  const { previous: latest, next } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);
  const viewer = await createTestPerson("StreakViewer");
  const steady = await createTestPerson("Steady"); // the last 3 reveals, and the next one
  const gappy = await createTestPerson("Gappy"); // the last 2, then a gap
  const lapsed = await createTestPerson("Lapsed"); // missed the latest
  const groupMate = await createTestPerson("StreakGroupMate"); // in a group with the viewer: the last 2
  const stranger = await createTestPerson("StreakStranger");

  const revealed = (person, weeksAgo) => ({ ...testPick(new Date(latest - weeksAgo * WEEK)), user_id: person.id });
  const { error: picksError } = await admin
    .from("picks")
    .insert([
      revealed(steady, 0),
      revealed(steady, 1),
      revealed(steady, 2),
      revealed(gappy, 0),
      revealed(gappy, 1),
      revealed(gappy, 3),
      revealed(gappy, 4),
      revealed(lapsed, 1),
      revealed(lapsed, 2),
      revealed(groupMate, 0),
      revealed(groupMate, 1),
    ]);
  if (picksError) throw new Error(`Couldn't add the streak picks: ${picksError.message}`);
  // Steady has already picked for the upcoming reveal too.
  const { error: upcomingError } = await steady.client.from("picks").insert(testPick(new Date(next)));
  if (upcomingError) throw new Error(`Couldn't add Steady's upcoming pick: ${upcomingError.message}`);

  for (const person of [steady, gappy, lapsed]) await addFriend(viewer, person.code);
  const { data: groupId } = await viewer.client.rpc("create_group", { p_name: `${TEST_GROUP_PREFIX} ${runId} Streaks` });
  await joinGroup(groupMate, (await groupRow(groupId)).invite_code);

  const everyone = [steady, gappy, lapsed, groupMate, stranger].map((person) => person.id);
  const streaksFor = async (client, at = latest) => {
    const { data, error } = await client.rpc("pick_streaks", { people: everyone, latest: new Date(at).toISOString() });
    if (error) return { error };
    return Object.fromEntries((data ?? []).map((row) => [row.user_id, row.streak]));
  };

  const seen = await streaksFor(viewer.client);
  check("Three revealed weeks in a row is a streak of 3", seen[steady.id] === 3, JSON.stringify(seen[steady.id]));
  check("...and the upcoming pick doesn't add to it", seen[steady.id] !== 4);
  check("A gap ends the streak (2, not 4)", seen[gappy.id] === 2, JSON.stringify(seen[gappy.id]));
  check("Missing the latest reveal makes it 0", (seen[lapsed.id] ?? 0) === 0, JSON.stringify(seen[lapsed.id]));
  check("A group-mate's streak counts too", seen[groupMate.id] === 2, JSON.stringify(seen[groupMate.id]));
  check("A stranger has no streak (nothing about them comes back)", !(stranger.id in seen));

  const own = await streaksFor(steady.client);
  check("Your own streak leaves out your pick for the upcoming reveal", own[steady.id] === 3, JSON.stringify(own[steady.id]));
  {
    // Asking about the upcoming reveal as if it had happened changes
    // nothing: its picks still don't count, for anyone.
    const early = await streaksFor(viewer.client, next);
    const earlyOwn = await streaksFor(steady.client, next);
    check(
      "Asking about the upcoming reveal early never counts its picks",
      (early[steady.id] ?? 0) === 0 && (earlyOwn[steady.id] ?? 0) === 0,
      `${JSON.stringify(early[steady.id])} / ${JSON.stringify(earlyOwn[steady.id])}`,
    );
  }
  {
    const theirs = await streaksFor(stranger.client);
    check("A stranger sees nobody's streak", Object.keys(theirs).length === 0, JSON.stringify(theirs));
  }
  {
    const { error } = await loggedOut.rpc("pick_streaks", { people: everyone, latest: new Date(latest).toISOString() });
    check("Logged-out visitors can't ask at all", Boolean(error), "it answered");
  }
  {
    // Once the viewer and Steady aren't connected any more.
    await viewer.client.rpc("remove_friend", { p_friend_id: steady.id });
    const after = await streaksFor(viewer.client);
    check("Once unfriended, their streak disappears", !(steady.id in after), JSON.stringify(after[steady.id]));
  }
}

// Group streaks (group_streak): the revealed weeks in a row, back from the
// latest reveal, in which every member of the group at that reveal (joined at
// or before its reveal_at, and not since left) picked. A reveal with no
// members ends it, a pick for the upcoming reveal never counts, and only the
// group's own members get a number: everyone else gets 0. Join times are set
// by the server, to put people in the group at past reveals.
async function groupStreaks() {
  console.log("\nGroup streaks");
  const WEEK = 7 * DAY;
  const MINUTE = 60 * 1000;
  const { previous: latest, next } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);
  const longAgo = new Date(latest - 10 * WEEK);

  const alpha = await createTestPerson("GsAlpha"); // Steady: the last 4 reveals, and the next one
  const beta = await createTestPerson("GsBeta"); // Steady: the last 3, and the next one
  const solo = await createTestPerson("GsSolo"); // alone in Solo: 0, 1 and 3 weeks ago
  const gamma = await createTestPerson("GsGamma"); // Late: the last 5
  const delta = await createTestPerson("GsDelta"); // joins Late after the reveal 2 weeks ago: the last 2
  const epsilon = await createTestPerson("GsEpsilon"); // joins Late, never picks, then leaves
  const zeta = await createTestPerson("GsZeta"); // alone in Lapsed: 1 and 2 weeks ago and the next one, not the latest
  const eta = await createTestPerson("GsEta"); // alone in Fresh: the last 4
  const friend = await createTestPerson("GsFriend"); // Alpha's friend, in none of these groups
  const stranger = await createTestPerson("GsStranger");

  const revealed = (person, at) => ({ ...testPick(new Date(at)), user_id: person.id });
  const weeksAgo = (person, ...weeks) => weeks.map((w) => revealed(person, latest - w * WEEK));
  const { error: picksError } = await admin
    .from("picks")
    .insert([
      ...weeksAgo(alpha, 0, 1, 2, 3),
      ...weeksAgo(beta, 0, 1, 2),
      ...weeksAgo(solo, 0, 1, 3),
      ...weeksAgo(gamma, 0, 1, 2, 3, 4),
      ...weeksAgo(delta, 0, 1),
      ...weeksAgo(zeta, 1, 2),
      ...weeksAgo(eta, 0, 1, 2, 3),
      // The dev server's test mode: reveals 2 minutes apart, before the latest.
      revealed(solo, latest - 2 * MINUTE),
      revealed(solo, latest - 4 * MINUTE),
    ]);
  if (picksError) throw new Error(`Couldn't add the group streak picks: ${picksError.message}`);
  // Alpha and Beta have already picked for the upcoming reveal (it mustn't
  // make Steady's streak 4), and so has Zeta (it mustn't rescue Lapsed's
  // missed latest week).
  for (const person of [alpha, beta, zeta]) {
    const { error } = await person.client.from("picks").insert(testPick(new Date(next)));
    if (error) throw new Error(`Couldn't add ${person.label}'s upcoming pick: ${error.message}`);
  }

  const makeGroup = async (creator, label, members = []) => {
    const { data: groupId, error } = await creator.client.rpc("create_group", {
      p_name: `${TEST_GROUP_PREFIX} ${runId} GS ${label}`,
    });
    if (error) throw new Error(`Couldn't create the ${label} group: ${error.message}`);
    const { invite_code: code } = await groupRow(groupId);
    for (const member of members) await joinGroup(member, code);
    return { id: groupId, code };
  };
  const setJoined = async (group, person, at) => {
    const { error } = await admin
      .from("group_members")
      .update({ joined_at: new Date(at).toISOString() })
      .eq("group_id", group.id)
      .eq("user_id", person.id);
    if (error) throw new Error(`Couldn't set ${person.label}'s join time: ${error.message}`);
  };

  const steady = await makeGroup(alpha, "Steady", [beta]);
  const soloGroup = await makeGroup(solo, "Solo");
  const late = await makeGroup(gamma, "Late", [delta]);
  const lapsed = await makeGroup(zeta, "Lapsed");
  const fresh = await makeGroup(eta, "Fresh");
  for (const [group, people] of [
    [steady, [alpha, beta]],
    [soloGroup, [solo]],
    [late, [gamma]],
    [lapsed, [zeta]],
  ]) {
    for (const person of people) await setJoined(group, person, longAgo);
  }
  // Delta joined on the Monday after the reveal 2 weeks ago.
  await setJoined(late, delta, latest - 2 * WEEK + DAY);
  // Eta's group had nobody in it until after the reveal 2 weeks ago.
  await setJoined(fresh, eta, latest - 2 * WEEK + DAY);
  await addFriend(friend, alpha.code);

  const streakOf = async (client, group, { at = latest, step } = {}) => {
    const { data, error } = await client.rpc("group_streak", {
      p_group: group,
      latest: new Date(at).toISOString(),
      ...(step ? { step } : {}),
    });
    return { streak: data, error };
  };
  const is = ({ streak, error }, expected) => !error && streak === expected;
  const show = ({ streak, error }) => error?.message ?? JSON.stringify(streak);

  // Counting.
  {
    const result = await streakOf(alpha.client, steady.id);
    check("Every member picking for 3 reveals in a row is a group streak of 3", is(result, 3), show(result));
    check("...and their picks for the upcoming reveal don't make it 4", is(result, 3), show(result));
    check("...one number, with nothing about songs or who picked", typeof result.streak === "number", show(result));
    const weekly = await streakOf(alpha.client, steady.id, { step: "7 days" });
    check("...the same when the week is given as the step", is(weekly, 3), show(weekly));
    const fromBeta = await streakOf(beta.client, steady.id);
    check("...and every member gets the same number", is(fromBeta, 3), show(fromBeta));
  }
  {
    const result = await streakOf(solo.client, soloGroup.id);
    check("A one-person group's streak is that person's picks, and a week nobody picked ends it (2, not 3)", is(result, 2), show(result));
    const minutes = await streakOf(solo.client, soloGroup.id, { step: "2 minutes" });
    check("In test mode, it steps back by the given minutes", is(minutes, 3), show(minutes));
  }
  {
    const result = await streakOf(zeta.client, lapsed.id);
    check("Nobody picking for the latest reveal makes it 0", is(result, 0), show(result));
    check("...even though they've already picked for the upcoming reveal", is(result, 0), show(result));
  }
  {
    const result = await streakOf(gamma.client, late.id);
    check("Someone who joined after a reveal doesn't break that week or earlier ones (5)", is(result, 5), show(result));
  }
  {
    await setJoined(late, delta, latest - 2 * WEEK);
    const result = await streakOf(gamma.client, late.id);
    check("Joining exactly at a reveal counts you for that reveal (so missing it ends the streak at 2)", is(result, 2), show(result));
    await setJoined(late, delta, latest - 2 * WEEK + DAY);
  }
  {
    // Epsilon joins now, after the latest reveal, and hasn't picked.
    await joinGroup(epsilon, late.code);
    const now = await streakOf(gamma.client, late.id);
    check("Joining after the latest reveal changes nothing yet", is(now, 5), show(now));
    // As if they'd joined on the Saturday before the latest reveal.
    await setJoined(late, epsilon, latest - DAY);
    const saturday = await streakOf(gamma.client, late.id);
    check("A member who joined before the latest reveal and didn't pick makes it 0", is(saturday, 0), show(saturday));
    const { error: leaveError } = await epsilon.client.rpc("leave_group", { p_group_id: late.id });
    if (leaveError) throw new Error(`Couldn't take Epsilon out of the group: ${leaveError.message}`);
    const after = await streakOf(gamma.client, late.id);
    check("Once that member leaves, they don't count for any week (back to 5)", is(after, 5), show(after));
    const theirs = await streakOf(epsilon.client, late.id);
    check("Someone who has left the group gets 0", is(theirs, 0), show(theirs));
  }
  {
    const result = await streakOf(eta.client, fresh.id);
    check("A reveal at which the group had no members ends the streak (2, not 4)", is(result, 2), show(result));
    await setJoined(fresh, eta, serverNow());
    const thisWeek = await streakOf(eta.client, fresh.id);
    check("A group whose members all joined after the latest reveal has 0", is(thisWeek, 0), show(thisWeek));
  }

  // Who can get it.
  {
    const result = await streakOf(friend.client, steady.id);
    check("A friend of a member who isn't in the group gets 0", is(result, 0), show(result));
  }
  {
    const result = await streakOf(stranger.client, steady.id);
    check("A stranger gets 0", is(result, 0), show(result));
  }
  {
    const result = await streakOf(alpha.client, globalThis.crypto.randomUUID());
    check("A group that doesn't exist gives 0", is(result, 0), show(result));
  }
  {
    const { error } = await loggedOut.rpc("group_streak", { p_group: steady.id, latest: new Date(latest).toISOString() });
    check("Logged-out visitors can't ask at all", Boolean(error), "it answered");
  }

  // All of your group streaks at once (my_group_streaks): one row per group
  // you're in, each the same as group_streak, and nothing about any other
  // group. Reuses the accounts and groups above (no new accounts).
  console.log("\nAll your group streaks at once");
  // Alpha also joins Late now, after the latest reveal (which changes nothing
  // there), so Alpha is in two groups.
  await joinGroup(alpha, late.code);
  const allOf = async (client, { at = latest, step } = {}) => {
    const { data, error } = await client.rpc("my_group_streaks", {
      latest: new Date(at).toISOString(),
      ...(step ? { step } : {}),
    });
    return { rows: data, error };
  };
  const byGroup = ({ rows }) => Object.fromEntries((rows ?? []).map((row) => [row.group_id, row.streak]));
  const showAll = ({ rows, error }) => error?.message ?? JSON.stringify(rows);
  {
    const result = await allOf(alpha.client);
    const streaks = byGroup(result);
    const single = await Promise.all([steady, late].map((group) => streakOf(alpha.client, group.id)));
    check(
      "You get one row for each group you're in",
      !result.error && Array.isArray(result.rows) && result.rows.length === 2 && steady.id in streaks && late.id in streaks,
      showAll(result),
    );
    check(
      "...each the same number group_streak gives you",
      !result.error && streaks[steady.id] === single[0].streak && streaks[late.id] === single[1].streak,
      `${showAll(result)} vs ${single.map(show).join(", ")}`,
    );
    check("...counted the same way (Steady 3, Late 5)", streaks[steady.id] === 3 && streaks[late.id] === 5, showAll(result));
    check("...and picks for the upcoming reveal never count (Steady stays 3, not 4)", streaks[steady.id] === 3, showAll(result));
    check(
      "...with only a group id and one number each: nothing about songs or who picked",
      !result.error &&
        Array.isArray(result.rows) &&
        result.rows.length > 0 &&
        result.rows.every(
          (row) => Object.keys(row).sort().join(",") === "group_id,streak" && typeof row.streak === "number",
        ),
      showAll(result),
    );
    const weekly = await allOf(alpha.client, { step: "7 days" });
    check("...the same when the week is given as the step", byGroup(weekly)[steady.id] === 3 && byGroup(weekly)[late.id] === 5, showAll(weekly));
  }
  {
    const result = await allOf(beta.client);
    check(
      "Another member of a group gets the same number for it, and nothing for groups they're not in",
      !result.error && result.rows?.length === 1 && byGroup(result)[steady.id] === 3,
      showAll(result),
    );
  }
  {
    const result = await allOf(zeta.client);
    check("A group whose streak is 0 still gets its row, with 0", !result.error && result.rows?.length === 1 && byGroup(result)[lapsed.id] === 0, showAll(result));
  }
  {
    const minutes = await allOf(solo.client, { step: "2 minutes" });
    check("In test mode, it steps back by the given minutes, as group_streak does (3)", !minutes.error && byGroup(minutes)[soloGroup.id] === 3, showAll(minutes));
  }
  {
    const result = await allOf(friend.client);
    check(
      "A friend of a member who isn't in the group gets nothing for it",
      !result.error && Array.isArray(result.rows) && !(steady.id in byGroup(result)) && result.rows.length === 0,
      showAll(result),
    );
  }
  {
    const result = await allOf(stranger.client);
    check(
      "A stranger gets nothing",
      !result.error && Array.isArray(result.rows) && result.rows.length === 0,
      showAll(result),
    );
  }
  {
    const result = await allOf(epsilon.client);
    check(
      "Someone who has left a group gets nothing for it",
      !result.error && Array.isArray(result.rows) && !(late.id in byGroup(result)),
      showAll(result),
    );
  }
  {
    const { error } = await loggedOut.rpc("my_group_streaks", { latest: new Date(latest).toISOString() });
    check("Logged-out visitors can't ask at all", Boolean(error), "it answered");
  }
}

// Who's locked in: group members can see whether each other has picked for
// the upcoming reveal (yes or no only, through group_lock_ins), but never
// which song, and nobody else sees anything.
async function lockIns() {
  console.log("\nWho's locked in");
  const { previous: latest, next } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);
  const viewer = await createTestPerson("LockViewer"); // in the group, hasn't picked
  const picker = await createTestPerson("LockPicker"); // in the group, has picked
  const waiter = await createTestPerson("LockWaiter"); // in the group, only picked last week
  const friend = await createTestPerson("LockFriend"); // the viewer's friend, not in the group, has picked
  const stranger = await createTestPerson("LockStranger"); // in another group with the picker

  const { data: groupId } = await viewer.client.rpc("create_group", { p_name: `${TEST_GROUP_PREFIX} ${runId} Lock-ins` });
  const { invite_code: inviteCode } = await groupRow(groupId);
  await joinGroup(picker, inviteCode);
  await joinGroup(waiter, inviteCode);
  await addFriend(viewer, friend.code);
  const { data: otherGroupId } = await picker.client.rpc("create_group", { p_name: `${TEST_GROUP_PREFIX} ${runId} Lock-ins 2` });
  await joinGroup(stranger, (await groupRow(otherGroupId)).invite_code);

  const upcoming = new Date(next);
  const { data: pick, error: pickError } = await picker.client
    .from("picks")
    .insert(testPick(upcoming, { track_name: "Secret song" }))
    .select("id")
    .single();
  if (pickError) throw new Error(`Couldn't add the picker's pick: ${pickError.message}`);
  const { error: friendPickError } = await friend.client.from("picks").insert(testPick(upcoming));
  if (friendPickError) throw new Error(`Couldn't add the friend's pick: ${friendPickError.message}`);
  const { error: lastWeekError } = await admin
    .from("picks")
    .insert({ ...testPick(new Date(latest)), user_id: waiter.id });
  if (lastWeekError) throw new Error(`Couldn't add last week's pick: ${lastWeekError.message}`);

  const lockInsFor = async (client, { group, reveal = upcoming } = {}) => {
    const { data, error } = await client.rpc("group_lock_ins", {
      reveal: reveal.toISOString(),
      ...(group ? { only_group: group } : {}),
    });
    return { rows: data ?? [], error };
  };
  const statusOf = (rows, person) => rows.find((row) => row.user_id === person.id)?.locked_in;

  {
    const { rows, error } = await lockInsFor(viewer.client, { group: groupId });
    check("A member gets a yes or no for every member of their group", !error && rows.length === 3, error?.message ?? JSON.stringify(rows.length));
    check(
      "...yes for someone who's picked, no for someone who hasn't",
      statusOf(rows, picker) === true && statusOf(rows, viewer) === false,
      JSON.stringify(rows),
    );
    check("...and a pick for last week's reveal doesn't count", statusOf(rows, waiter) === false, JSON.stringify(statusOf(rows, waiter)));
    check(
      "...with no song details at all (only group, person and yes or no)",
      rows.every((row) => Object.keys(row).sort().join() === "group_id,locked_in,user_id") &&
        !JSON.stringify(rows).includes("Secret song"),
      JSON.stringify(rows[0]),
    );
  }
  {
    const { error } = await viewer.client
      .rpc("group_lock_ins", { reveal: upcoming.toISOString(), only_group: groupId })
      .select("track_name");
    check("Asking it for song details is refused (there are none to give)", Boolean(error), "it answered");
    const { rows } = await lockInsFor(viewer.client, { group: globalThis.crypto.randomUUID() });
    check("A group that doesn't exist gives nothing", rows.length === 0, JSON.stringify(rows));
  }
  {
    const { data, error } = await viewer.client.from("picks").select("id, track_name").eq("user_id", picker.id);
    check("The picks table still hides a group-mate's song before the reveal", !error && (data ?? []).length === 0, JSON.stringify(data));
    check("...and the picker can still see their own", await canSee(picker.client, pick.id));
  }
  {
    // On Home: all your groups at once.
    const { rows } = await lockInsFor(viewer.client);
    check(
      "Asking about all your groups covers only the groups you're in",
      rows.length === 3 && rows.every((row) => row.group_id === groupId),
      JSON.stringify(rows.map((row) => row.group_id)),
    );
    check("...so a friend outside your groups doesn't appear", statusOf(rows, friend) === undefined);
    const { rows: pickersRows } = await lockInsFor(picker.client);
    check(
      "Someone in two groups gets both, each with its own members",
      pickersRows.filter((row) => row.group_id === groupId).length === 3 &&
        pickersRows.filter((row) => row.group_id === otherGroupId).length === 2,
      JSON.stringify(pickersRows.length),
    );
  }
  {
    const { rows: strangers } = await lockInsFor(stranger.client, { group: groupId });
    check("A stranger gets nothing for a group they aren't in", strangers.length === 0, JSON.stringify(strangers));
    const { rows: friends } = await lockInsFor(friend.client, { group: groupId });
    check("A friend who isn't in the group gets nothing for it either", friends.length === 0, JSON.stringify(friends));
    const { error } = await loggedOut.rpc("group_lock_ins", { reveal: upcoming.toISOString(), only_group: groupId });
    check("Logged-out visitors can't ask at all", Boolean(error), "it answered");
  }
  {
    const { rows } = await lockInsFor(viewer.client, { group: groupId, reveal: new Date(latest) });
    check("Asking about a reveal that has already happened gives nothing", rows.length === 0, JSON.stringify(rows));
  }
  {
    await picker.client.from("picks").update({ track_name: "Another song" }).eq("id", pick.id);
    const { rows } = await lockInsFor(viewer.client, { group: groupId });
    check("Changing your song keeps you locked in", statusOf(rows, picker) === true, JSON.stringify(rows));
    await picker.client.from("picks").delete().eq("id", pick.id);
    const { rows: afterRemoving } = await lockInsFor(viewer.client, { group: groupId });
    check("Removing your pick takes you out", statusOf(afterRemoving, picker) === false, JSON.stringify(afterRemoving));
  }
  {
    await waiter.client.rpc("leave_group", { p_group_id: groupId });
    const { rows } = await lockInsFor(waiter.client, { group: groupId });
    check("Once you've left a group, you get nothing for it", rows.length === 0, JSON.stringify(rows));
    const { rows: theirs } = await lockInsFor(viewer.client, { group: groupId });
    check("...and the others no longer see you in it", statusOf(theirs, waiter) === undefined && theirs.length === 2, JSON.stringify(theirs));
  }
  {
    // The creator (the viewer) removes someone who's locked in.
    const { error: repickError } = await picker.client.from("picks").insert(testPick(upcoming));
    if (repickError) throw new Error(`Couldn't add the picker's new pick: ${repickError.message}`);
    const { rows: before } = await lockInsFor(viewer.client, { group: groupId });
    await viewer.client.rpc("remove_group_member", { p_group_id: groupId, p_member_id: picker.id });
    const { rows: after } = await lockInsFor(viewer.client, { group: groupId });
    const lockedIn = (rows) => rows.filter((row) => row.locked_in).length;
    check(
      "Removing a member who's locked in lowers the count (1/2 → 0/1)",
      lockedIn(before) === 1 && before.length === 2 && lockedIn(after) === 0 && after.length === 1,
      `${lockedIn(before)}/${before.length} → ${lockedIn(after)}/${after.length}`,
    );
    const { rows: theirs } = await lockInsFor(picker.client, { group: groupId });
    check("...and they get nothing for that group any more", theirs.length === 0, JSON.stringify(theirs));
  }
}

// Who's locked in, among friends: you can see whether each of your friends
// has picked for the upcoming reveal (yes or no only, through
// friend_lock_ins), but never which song, and nothing about anyone else.
async function friendLockIns() {
  console.log("\nWho's locked in, among friends");
  const { previous: latest, next } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);
  const upcoming = new Date(next);
  const viewer = await createTestPerson("FriendLockViewer");
  const pal = await createTestPerson("FriendLockPal"); // a friend who has picked
  const quiet = await createTestPerson("FriendLockQuiet"); // a friend who hasn't
  const lastWeek = await createTestPerson("FriendLockLastWeek"); // a friend who only picked last week
  const mate = await createTestPerson("FriendLockMate"); // in a group with the viewer, not a friend, has picked
  const palsFriend = await createTestPerson("FriendLockPalsFriend"); // the pal's friend, not the viewer's, has picked

  for (const person of [pal, quiet, lastWeek]) await addFriend(viewer, person.code);
  await addFriend(pal, palsFriend.code);
  const { data: groupId } = await viewer.client.rpc("create_group", { p_name: `${TEST_GROUP_PREFIX} ${runId} Friend lock-ins` });
  await joinGroup(mate, (await groupRow(groupId)).invite_code);

  const { data: pick, error: pickError } = await pal.client
    .from("picks")
    .insert(testPick(upcoming, { track_name: "Secret song" }))
    .select("id")
    .single();
  if (pickError) throw new Error(`Couldn't add the pal's pick: ${pickError.message}`);
  for (const person of [mate, palsFriend]) {
    const { error } = await person.client.from("picks").insert(testPick(upcoming));
    if (error) throw new Error(`Couldn't add a pick: ${error.message}`);
  }
  const { error: lastWeekError } = await admin
    .from("picks")
    .insert({ ...testPick(new Date(latest)), user_id: lastWeek.id });
  if (lastWeekError) throw new Error(`Couldn't add last week's pick: ${lastWeekError.message}`);

  // The owner, if the owner switch is on, is everyone's friend: leave them out.
  const lockInsFor = async (client, reveal = upcoming) => {
    const { data, error } = await client.rpc("friend_lock_ins", { reveal: reveal.toISOString() });
    return { rows: (data ?? []).filter((row) => row.user_id !== ownerId), error };
  };
  const statusOf = (rows, person) => rows.find((row) => row.user_id === person.id)?.locked_in;

  {
    const { rows, error } = await lockInsFor(viewer.client);
    check("You get a yes or no for each of your friends", !error && rows.length === 3, error?.message ?? JSON.stringify(rows.length));
    check(
      "...yes for a friend who's picked, no for one who hasn't",
      statusOf(rows, pal) === true && statusOf(rows, quiet) === false,
      JSON.stringify(rows),
    );
    check("...and a pick for last week's reveal doesn't count", statusOf(rows, lastWeek) === false);
    check(
      "...with no song details at all (only the person and yes or no)",
      rows.every((row) => Object.keys(row).sort().join() === "locked_in,user_id") && !JSON.stringify(rows).includes("Secret song"),
      JSON.stringify(rows[0]),
    );
    check("A group-mate who isn't your friend isn't in it", statusOf(rows, mate) === undefined);
    check("Nor is a friend of a friend", statusOf(rows, palsFriend) === undefined);
  }
  {
    // A friend request waiting, either way, isn't a friendship yet. (The
    // group-mate asks the viewer; the viewer asks the pal's friend. Both
    // have picked. Reusing them keeps test:db under the test project's
    // limit on log-ins.)
    await mate.client.rpc("send_friend_request", { p_person_id: viewer.id });
    await viewer.client.rpc("send_friend_request", { p_person_id: palsFriend.id });
    const { rows } = await lockInsFor(viewer.client);
    check(
      "Someone with a friend request waiting (either way) isn't in it",
      statusOf(rows, mate) === undefined && statusOf(rows, palsFriend) === undefined,
      JSON.stringify(rows.length),
    );
    const { rows: theirs } = await lockInsFor(mate.client);
    check("...and you're not in theirs", statusOf(theirs, viewer) === undefined);
  }
  {
    await joinGroup(pal, (await groupRow(groupId)).invite_code);
    const { rows } = await lockInsFor(viewer.client);
    check(
      "A friend who's also a group-mate is listed once",
      rows.filter((row) => row.user_id === pal.id).length === 1 && rows.length === 3,
      JSON.stringify(rows.length),
    );
  }
  {
    const { error } = await viewer.client.rpc("friend_lock_ins", { reveal: upcoming.toISOString() }).select("track_name");
    check("Asking it for song details is refused (there are none to give)", Boolean(error), "it answered");
    const { data, error: picksError } = await viewer.client.from("picks").select("id, track_name").eq("id", pick.id);
    check("The picks table still hides a friend's song before the reveal", !picksError && (data ?? []).length === 0, JSON.stringify(data));
  }
  {
    // The pal's friend sees only their own friend (the pal), nobody else.
    const { rows } = await lockInsFor(palsFriend.client);
    check(
      "Someone else only ever gets their own friends",
      rows.length === 1 && statusOf(rows, pal) === true,
      JSON.stringify(rows.map((row) => row.user_id === pal.id)),
    );
    const { error } = await loggedOut.rpc("friend_lock_ins", { reveal: upcoming.toISOString() });
    check("Logged-out visitors can't ask at all", Boolean(error), "it answered");
    const { rows: past } = await lockInsFor(viewer.client, new Date(latest));
    check("Asking about a reveal that has already happened gives nothing", past.length === 0, JSON.stringify(past));
  }
  {
    await pal.client.from("picks").update({ track_name: "Another song" }).eq("id", pick.id);
    check("Changing your song keeps you locked in", statusOf((await lockInsFor(viewer.client)).rows, pal) === true);
    await pal.client.from("picks").delete().eq("id", pick.id);
    check("Removing your pick takes you out", statusOf((await lockInsFor(viewer.client)).rows, pal) === false);
  }
  {
    await quiet.client.from("picks").insert(testPick(upcoming));
    await viewer.client.rpc("remove_friend", { p_friend_id: quiet.id });
    const { rows } = await lockInsFor(viewer.client);
    check("Once unfriended, they're gone from it", statusOf(rows, quiet) === undefined && rows.length === 2, JSON.stringify(rows.length));
    const { rows: theirs } = await lockInsFor(quiet.client);
    check("...both ways", statusOf(theirs, viewer) === undefined);
  }
}

// Song pick counts (song_pick_counts): for a revealed pick you can see, how
// many different people on Radia picked the same Spotify track that week
// (the poster included) and in earlier weeks, as numbers only. Picks for the
// upcoming reveal never count, and it answers nothing for picks you can't
// see. It reuses whoCanSeeWhat()'s Sam (the viewer), Sam's friend, Sam's
// group-mate and a stranger to Sam, plus three pickers who never log in (made
// by the server only), to keep logins down. Their picks are far in the past,
// on a track only this run uses, so nothing else in the database touches the
// numbers.
async function songPickCounts({ sam, friend, groupMate: mate, stranger }) {
  console.log("\nSong pick counts");
  const WEEK = 7 * DAY;
  const { previous: latest, next } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);
  const postWeek = new Date(latest - 60 * WEEK); // the week of the posts asked about
  const laterWeek = new Date(latest - 59 * WEEK); // a week after it (still long revealed)
  const weeksBefore = (count) => new Date(postWeek.getTime() - count * WEEK);
  const track = `Count${runId}Song`; // only this run picks it
  const otherTrack = `Count${runId}Other`;
  const loneTrack = `Count${runId}Lone`;

  // People who only ever pick (no login needed).
  const silentPerson = async (label) => {
    const { data, error } = await admin.auth.admin.createUser({
      email: `${TEST_EMAIL_PREFIX}${runId}-${label.toLowerCase()}@${TEST_EMAIL_DOMAIN}`,
      password: randomBytes(24).toString("base64url"),
      email_confirm: true,
      user_metadata: { display_name: `Test ${label} ${runId}` },
      app_metadata: { created_by: "radia-server" },
    });
    if (error) throw new Error(`Couldn't create test account ${label}: ${error.message}`);
    createdUserIds.push(data.user.id);
    return { id: data.user.id, label };
  };
  const p1 = await silentPerson("CountOne"); // this week, and three earlier weeks
  const p2 = await silentPerson("CountTwo"); // one earlier week only (deleted at the end)
  const p3 = await silentPerson("CountThree"); // the later week, and another song in the post's week

  const pickOf = (person, revealAt, trackId = track) => ({
    ...testPick(revealAt, { spotify_track_id: trackId, spotify_url: `https://open.spotify.com/track/${trackId}` }),
    user_id: person.id,
  });
  // The post's week: Sam, the friend, the group-mate, the stranger and P1
  // all picked the track (5 people). Before it: P1 in three weeks (once),
  // P2 once and the friend once (3 people). After it: P3 and the group-mate
  // (which mustn't count for the post's week). P3 picked another song in the
  // post's week, and the friend a song nobody else has, in the later week.
  const { data: inserted, error: picksError } = await admin
    .from("picks")
    .insert([
      pickOf(sam, postWeek),
      pickOf(friend, postWeek),
      pickOf(mate, postWeek),
      pickOf(stranger, postWeek),
      pickOf(p1, postWeek),
      pickOf(p1, weeksBefore(1)),
      pickOf(p1, weeksBefore(2)),
      pickOf(p1, weeksBefore(3)),
      pickOf(p2, weeksBefore(1)),
      pickOf(friend, weeksBefore(2)),
      pickOf(p3, laterWeek),
      pickOf(mate, laterWeek),
      pickOf(p3, postWeek, otherTrack),
      pickOf(friend, laterWeek, loneTrack),
    ])
    .select("id, user_id, reveal_at, spotify_track_id");
  if (picksError) throw new Error(`Couldn't add the song count picks: ${picksError.message}`);
  const idOf = (person, revealAt, trackId = track) =>
    inserted.find(
      (row) => row.user_id === person.id && Date.parse(row.reveal_at) === revealAt.getTime() && row.spotify_track_id === trackId,
    )?.id;
  const samsPick = idOf(sam, postWeek);
  const friendsPick = idOf(friend, postWeek);
  const matesPick = idOf(mate, postWeek);
  const strangersPick = idOf(stranger, postWeek);
  const p1sPick = idOf(p1, postWeek);
  const matesLaterPick = idOf(mate, laterWeek);
  const friendsLonePick = idOf(friend, laterWeek, loneTrack);
  const unknownId = randomUUID();

  const countsFor = async (client, ids) => {
    const { data, error } = await client.rpc("song_pick_counts", { pick_ids: ids });
    return { rows: data ?? [], error };
  };
  const rowFor = (rows, id) => rows.find((row) => row.pick_id === id);
  const numbers = (row) => (row ? `${row.this_week}/${row.before}` : "no row");
  const allIds = [samsPick, friendsPick, matesPick, strangersPick, p1sPick, matesLaterPick, friendsLonePick, unknownId];

  const { rows: first, error: firstError } = await countsFor(sam.client, allIds);
  {
    check("A signed-in person can ask for song pick counts", !firstError, firstError?.message);
    const own = rowFor(first, samsPick);
    check(
      "Your own revealed pick: everyone on Radia who picked it that week (5, you and strangers included), and before (3), with someone in three earlier weeks and that week too counted once in each",
      own?.this_week === 5 && own?.before === 3,
      numbers(own),
    );
    check("A friend's revealed pick gets the same counts", numbers(rowFor(first, friendsPick)) === "5/3", numbers(rowFor(first, friendsPick)));
    check("A group-mate's revealed pick gets the same counts", numbers(rowFor(first, matesPick)) === "5/3", numbers(rowFor(first, matesPick)));
    check(
      "A later week counts everyone from every earlier week as before (2 that week, 6 before), the group-mate in both",
      numbers(rowFor(first, matesLaterPick)) === "2/6",
      numbers(rowFor(first, matesLaterPick)),
    );
    check(
      "A song nobody else has ever picked is 1 that week and 0 before",
      numbers(rowFor(first, friendsLonePick)) === "1/0",
      numbers(rowFor(first, friendsLonePick)),
    );
    check("No row for a stranger's pick", rowFor(first, strangersPick) === undefined && rowFor(first, p1sPick) === undefined, JSON.stringify(first.length));
    check("No row for an unknown ID", rowFor(first, unknownId) === undefined);
    check(
      "Only rows for the picks asked about that you can see (5 here)",
      first.length === 5,
      JSON.stringify(first.map((row) => row.pick_id)),
    );
    check(
      "...each with only pick_id, this_week and before (no people, names, songs or captions)",
      first.length > 0 &&
        first.every((row) => Object.keys(row).sort().join() === "before,pick_id,this_week") &&
        !JSON.stringify(first).includes(track) &&
        !JSON.stringify(first).includes("A test caption"),
      JSON.stringify(first[0]),
    );
  }
  {
    const { error } = await sam.client.rpc("song_pick_counts", { pick_ids: [samsPick] }).select("user_id");
    const { error: fine } = await sam.client.rpc("song_pick_counts", { pick_ids: [samsPick] });
    check("Asking it for who picked is refused (there's nobody to give)", !fine && Boolean(error), fine?.message ?? "it answered");
  }
  {
    const { rows: theirs } = await countsFor(stranger.client, [samsPick, friendsPick, matesPick]);
    const { rows: own } = await countsFor(stranger.client, [strangersPick]);
    check(
      "A stranger gets nothing for Sam's, Sam's friend's or Sam's group-mate's picks, only for their own",
      theirs.length === 0 && numbers(rowFor(own, strangersPick)) === "5/3",
      `${JSON.stringify(theirs.length)} / ${numbers(rowFor(own, strangersPick))}`,
    );
  }
  {
    // Picks for the upcoming reveal: Sam's own, the friend's and P2's, all of
    // the same track. P2 has never picked it for a revealed week since.
    const { data: samsUpcoming, error: samsError } = await sam.client
      .from("picks")
      .insert(testPick(new Date(next), { spotify_track_id: track, spotify_url: `https://open.spotify.com/track/${track}` }))
      .select("id")
      .single();
    if (samsError) throw new Error(`Couldn't add Sam's upcoming pick: ${samsError.message}`);
    const { data: friendsUpcoming, error: friendsError } = await friend.client
      .from("picks")
      .insert(testPick(new Date(next), { spotify_track_id: track, spotify_url: `https://open.spotify.com/track/${track}` }))
      .select("id")
      .single();
    if (friendsError) throw new Error(`Couldn't add the friend's upcoming pick: ${friendsError.message}`);
    const { error: p2Error } = await admin.from("picks").insert(pickOf(p2, new Date(next)));
    if (p2Error) throw new Error(`Couldn't add P2's upcoming pick: ${p2Error.message}`);

    const { rows } = await countsFor(sam.client, [...allIds, samsUpcoming.id, friendsUpcoming.id]);
    check("No row for your own pick for the upcoming reveal", rowFor(rows, samsUpcoming.id) === undefined && rows.length > 0, JSON.stringify(rows.length));
    check("No row for a friend's pick for the upcoming reveal", rowFor(rows, friendsUpcoming.id) === undefined && rows.length > 0, JSON.stringify(rows.length));
    check(
      "Upcoming picks of the same song change no count",
      numbers(rowFor(rows, samsPick)) === "5/3" &&
        numbers(rowFor(rows, matesLaterPick)) === "2/6" &&
        numbers(rowFor(rows, friendsLonePick)) === "1/0",
      `${numbers(rowFor(rows, samsPick))}, ${numbers(rowFor(rows, matesLaterPick))}, ${numbers(rowFor(rows, friendsLonePick))}`,
    );
    const { data, error } = await sam.client.from("picks").select("id").eq("id", friendsUpcoming.id);
    check("The picks table still hides a friend's upcoming pick", !error && (data ?? []).length === 0, JSON.stringify(data));
  }
  {
    const { error } = await loggedOut.rpc("song_pick_counts", { pick_ids: [samsPick] });
    check("Logged-out visitors can't ask at all", Boolean(error), "it answered");
  }
  {
    const many = (count) => [samsPick, ...Array.from({ length: count - 1 }, () => randomUUID())];
    const { rows, error } = await countsFor(sam.client, many(200));
    check("200 IDs in one call are fine", !error && numbers(rowFor(rows, samsPick)) === "5/3", error?.message ?? numbers(rowFor(rows, samsPick)));
    const { rows: tooMany, error: refused } = await countsFor(sam.client, many(201));
    check("More than 200 IDs in one call is refused with an error", Boolean(refused) && tooMany.length === 0, "it answered");
  }
  {
    // P2 (who picked it in one earlier week) deletes their account.
    await deletePerson(p2);
    const { rows } = await countsFor(sam.client, [samsPick, matesLaterPick]);
    check(
      "A deleted account's picks no longer count (5/3 → 5/2, 2/6 → 2/5)",
      numbers(rowFor(rows, samsPick)) === "5/2" && numbers(rowFor(rows, matesLaterPick)) === "2/5",
      `${numbers(rowFor(rows, samsPick))}, ${numbers(rowFor(rows, matesLaterPick))}`,
    );
  }
}

// Listen counts on posts (record_post_listen, post_listen_counts): how many
// different people other than the poster have played a revealed post's
// preview in Radia. Recording works only for the caller, for a revealed pick
// they may already see (a friend's or group-mate's), once per person; their
// own pick, an upcoming pick, a stranger's or an unknown ID records nothing,
// without an error. Counts come back only for revealed picks the caller may
// see, as a number only: who listened is never readable, not even by the
// poster, and the table behind it can't be read or written through the API.
// It reuses whoCanSeeWhat()'s Sam (the poster), Sam's friend, Sam's
// group-mate (not connected to the friend) and a stranger to Sam, plus one
// new account (a friend who listens, unfriends, then is deleted). The posts
// are far in the past, so nothing else in the database touches them. The
// table behind it is public.post_listens (pick_id, user_id), read here only as
// the server, to see what was really stored.
const LISTENS_TABLE = "post_listens";
async function listenCounts({ sam, friend, groupMate: mate, stranger }) {
  console.log("\nListen counts on posts");
  const WEEK = 7 * DAY;
  const { previous: latest, next } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);
  const postWeek = new Date(latest - 80 * WEEK);
  const unknownId = randomUUID();

  const { data: inserted, error: picksError } = await admin
    .from("picks")
    .insert([
      { ...testPick(postWeek), user_id: sam.id },
      { ...testPick(postWeek), user_id: friend.id },
      { ...testPick(postWeek), user_id: mate.id },
      { ...testPick(postWeek), user_id: stranger.id },
    ])
    .select("id, user_id");
  if (picksError) throw new Error(`Couldn't add the listen count picks: ${picksError.message}`);
  const postOf = (person) => inserted.find((row) => row.user_id === person.id)?.id;
  const samsPost = postOf(sam);
  const friendsPost = postOf(friend);
  const matesPost = postOf(mate);
  const strangersPost = postOf(stranger);

  // The friend's pick for the upcoming reveal (made earlier in the run, or now).
  const upcomingOf = async (person) => {
    const { data: found } = await admin
      .from("picks")
      .select("id")
      .eq("user_id", person.id)
      .eq("reveal_at", new Date(next).toISOString())
      .maybeSingle();
    if (found) return found.id;
    const { data: made, error } = await admin
      .from("picks")
      .insert({ ...testPick(new Date(next)), user_id: person.id })
      .select("id")
      .single();
    if (error) throw new Error(`Couldn't add ${person.label}'s upcoming pick: ${error.message}`);
    return made.id;
  };
  const friendsUpcoming = await upcomingOf(friend);
  const samsUpcoming = await upcomingOf(sam);

  const listen = (client, pickId) => client.rpc("record_post_listen", { pick_id: pickId });
  const countsFor = async (client, ids) => {
    const { data, error } = await client.rpc("post_listen_counts", { pick_ids: ids });
    return { rows: data ?? [], error };
  };
  const rowFor = (rows, id) => rows.find((row) => row.pick_id === id);
  const countOf = async (client, id) => rowFor((await countsFor(client, [id])).rows, id)?.listeners;
  // What's really stored, read as the server (ignoring the rules).
  const storedListeners = async (pickId) => {
    const { data } = await admin.from(LISTENS_TABLE).select("user_id").eq("pick_id", pickId);
    return (data ?? []).map((row) => row.user_id).sort();
  };
  const nothingUseful = (data) => data === null || data === undefined || data === "";

  {
    const { error } = await admin.from(LISTENS_TABLE).select("pick_id, user_id").limit(1);
    check(`(Set-up) The ${LISTENS_TABLE} table exists, with pick_id and user_id, for the checks below`, !error, error?.message);
  }

  // --- Logged out ------------------------------------------------------------------
  {
    const { error } = await listen(loggedOut, samsPost);
    check("Logged-out visitors can't record a listen", Boolean(error), "it answered");
    const { error: countError } = await loggedOut.rpc("post_listen_counts", { pick_ids: [samsPost] });
    check("...or ask for listen counts", Boolean(countError), "it answered");
    const { error: tableError } = await admin.from(LISTENS_TABLE).select("pick_id").limit(1);
    check("...and nothing was recorded", !tableError && (await storedListeners(samsPost)).length === 0, tableError?.message);
  }

  // --- Counts with nobody listening yet ------------------------------------------------
  {
    const { rows, error } = await countsFor(sam.client, [samsPost, friendsPost, matesPost]);
    check("A signed-in person can ask for listen counts", !error, error?.message);
    check(
      "Visible revealed picks nobody has listened to get a row with 0 (your own, a friend's, a group-mate's)",
      rows.length === 3 && [samsPost, friendsPost, matesPost].every((id) => rowFor(rows, id)?.listeners === 0),
      JSON.stringify(rows),
    );
  }

  // --- Recording ----------------------------------------------------------------------
  {
    const { data, error } = await listen(friend.client, samsPost);
    check("A friend can record a listen of Sam's revealed post", !error, error?.message);
    check("...and record_post_listen() returns nothing useful", !error && nothingUseful(data), JSON.stringify(data));
    check("...which counts 1", (await countOf(sam.client, samsPost)) === 1, JSON.stringify(await countOf(sam.client, samsPost)));
    check("...stored once, for the friend", JSON.stringify(await storedListeners(samsPost)) === JSON.stringify([friend.id]));
  }
  {
    const first = await listen(friend.client, samsPost);
    const second = await listen(friend.client, samsPost);
    check(
      "Playing it again (twice more) is fine, but the friend still counts once",
      !first.error && !second.error && (await countOf(sam.client, samsPost)) === 1 && (await storedListeners(samsPost)).length === 1,
      first.error?.message ?? second.error?.message ?? JSON.stringify(await countOf(sam.client, samsPost)),
    );
  }
  {
    const { error } = await listen(mate.client, samsPost);
    await listen(mate.client, samsPost);
    check("A group-mate can record a listen of Sam's revealed post", !error, error?.message);
    check(
      "...which makes 2 different people, the group-mate counted once",
      (await countOf(sam.client, samsPost)) === 2 &&
        JSON.stringify(await storedListeners(samsPost)) === JSON.stringify([friend.id, mate.id].sort()),
      JSON.stringify(await countOf(sam.client, samsPost)),
    );
  }
  {
    const { error } = await listen(sam.client, samsPost);
    check(
      "Playing your own post records nothing (without an error)",
      !error && (await countOf(sam.client, samsPost)) === 2 && !(await storedListeners(samsPost)).includes(sam.id),
      error?.message ?? JSON.stringify(await countOf(sam.client, samsPost)),
    );
  }
  {
    const { error } = await listen(stranger.client, samsPost);
    check(
      "A stranger can't record a listen of Sam's post (nothing recorded, no error)",
      !error && (await countOf(sam.client, samsPost)) === 2 && !(await storedListeners(samsPost)).includes(stranger.id),
      error?.message ?? JSON.stringify(await countOf(sam.client, samsPost)),
    );
  }
  {
    const { error } = await listen(sam.client, strangersPost);
    check(
      "Sam can't record a listen of a stranger's post (nothing recorded, no error)",
      !error && (await storedListeners(strangersPost)).length === 0,
      error?.message,
    );
    const { error: crossError } = await listen(friend.client, matesPost);
    check(
      "Sam's friend can't record a listen of Sam's group-mate's post (they aren't connected)",
      !crossError && (await storedListeners(matesPost)).length === 0,
      crossError?.message,
    );
  }
  {
    const fromSam = await listen(sam.client, friendsUpcoming);
    const fromFriend = await listen(friend.client, friendsUpcoming);
    const ownUpcoming = await listen(sam.client, samsUpcoming);
    check(
      "Nobody can record a listen of a pick for the upcoming reveal, a friend's or their own (no error)",
      !fromSam.error &&
        !fromFriend.error &&
        !ownUpcoming.error &&
        (await storedListeners(friendsUpcoming)).length === 0 &&
        (await storedListeners(samsUpcoming)).length === 0,
      fromSam.error?.message ?? fromFriend.error?.message ?? ownUpcoming.error?.message,
    );
  }
  {
    const { error } = await listen(sam.client, unknownId);
    check("A pick that doesn't exist records nothing, without an error", !error && (await storedListeners(unknownId)).length === 0, error?.message);
  }
  {
    await sam.client.rpc("record_post_listen", { pick_id: friendsPost, user_id: stranger.id });
    await sam.client.rpc("record_post_listen", { pick_id: friendsPost, p_user_id: stranger.id });
    check(
      "record_post_listen() takes no user id: Sam can't record a listen for someone else",
      !(await storedListeners(friendsPost)).includes(stranger.id),
    );
  }

  // --- Reading counts ---------------------------------------------------------------------
  {
    const ids = [samsPost, friendsPost, matesPost, strangersPost, friendsUpcoming, samsUpcoming, unknownId];
    const { rows, error } = await countsFor(sam.client, ids);
    check(
      "Sam gets rows only for the revealed picks they can see (3 here)",
      !error && rows.length === 3 && Boolean(rowFor(rows, samsPost) && rowFor(rows, friendsPost) && rowFor(rows, matesPost)),
      error?.message ?? JSON.stringify(rows.map((row) => row.pick_id)),
    );
    const answered = !error && rows.length > 0;
    check("No row for a stranger's post", answered && rowFor(rows, strangersPost) === undefined, error?.message);
    check(
      "No row for a pick for the upcoming reveal, a friend's or your own",
      answered && rowFor(rows, friendsUpcoming) === undefined && rowFor(rows, samsUpcoming) === undefined,
      error?.message,
    );
    check("No row for an unknown ID", answered && rowFor(rows, unknownId) === undefined, error?.message);
    check("The poster sees their own post's count (2)", rowFor(rows, samsPost)?.listeners === 2, JSON.stringify(rowFor(rows, samsPost)));
    check(
      "...each row with only pick_id and listeners (a whole number), never who listened",
      rows.length > 0 &&
        rows.every((row) => Object.keys(row).sort().join() === "listeners,pick_id" && Number.isInteger(row.listeners)) &&
        !JSON.stringify(rows).includes(friend.id) &&
        !JSON.stringify(rows).includes(mate.id),
      JSON.stringify(rows[0]),
    );
  }
  {
    const { error } = await sam.client.rpc("post_listen_counts", { pick_ids: [samsPost] }).select("user_id");
    const { error: fine } = await sam.client.rpc("post_listen_counts", { pick_ids: [samsPost] });
    check("Asking it for who listened is refused (there's nobody to give)", !fine && Boolean(error), fine?.message ?? "it answered");
  }
  check(
    "Sam's friend sees the same count (2), including the group-mate they aren't connected to",
    (await countOf(friend.client, samsPost)) === 2,
    JSON.stringify(await countOf(friend.client, samsPost)),
  );
  check("Sam's group-mate sees the same count (2)", (await countOf(mate.client, samsPost)) === 2, JSON.stringify(await countOf(mate.client, samsPost)));
  {
    const { rows } = await countsFor(stranger.client, [samsPost, friendsPost, matesPost]);
    const { rows: own } = await countsFor(stranger.client, [strangersPost]);
    check(
      "A stranger gets no row for Sam's, Sam's friend's or Sam's group-mate's posts, only for their own (0)",
      rows.length === 0 && rowFor(own, strangersPost)?.listeners === 0,
      `${rows.length} / ${JSON.stringify(own)}`,
    );
  }
  {
    const { rows, error } = await countsFor(friend.client, [friendsUpcoming, friendsPost]);
    check(
      "Not even the picker gets a row for their own pick for the upcoming reveal (only for their revealed one)",
      !error && rows.length === 1 && rowFor(rows, friendsPost) !== undefined && rowFor(rows, friendsUpcoming) === undefined,
      error?.message ?? JSON.stringify(rows),
    );
  }
  {
    const { data, error } = await friend.client.from("picks").select("id").eq("id", samsUpcoming);
    check("The picks table still hides Sam's upcoming pick from a friend", !error && (data ?? []).length === 0, JSON.stringify(data));
  }

  // --- The 200 limit ------------------------------------------------------------------------
  {
    const many = (count) => [samsPost, ...Array.from({ length: count - 1 }, () => randomUUID())];
    const { rows, error } = await countsFor(sam.client, many(200));
    check("200 IDs in one call are fine", !error && rowFor(rows, samsPost)?.listeners === 2, error?.message ?? JSON.stringify(rowFor(rows, samsPost)));
    const { rows: tooMany, error: refused } = await countsFor(sam.client, many(201));
    check(
      "More than 200 IDs in one call is refused with an error (22023)",
      refused?.code === "22023" && tooMany.length === 0,
      refused ? `${refused.code}: ${refused.message}` : "it answered",
    );
  }

  // --- The table, directly ---------------------------------------------------------------------
  {
    const read = async (client) => {
      const { data, error } = await client.from(LISTENS_TABLE).select("*");
      return error ? 0 : data.length;
    };
    const stored = (await storedListeners(samsPost)).length;
    check("Sam (the poster) can't read who listened, directly", stored > 0 && (await read(sam.client)) === 0, `${stored} stored`);
    for (const [who, person] of [
      ["the friend (a listener)", friend],
      ["the group-mate (a listener)", mate],
      ["a stranger", stranger],
    ]) {
      check(`...nor can ${who}`, stored > 0 && (await read(person.client)) === 0);
    }
    check("...nor a logged-out visitor", stored > 0 && (await read(loggedOut)) === 0);
  }
  {
    const before = JSON.stringify(await storedListeners(samsPost));
    const strangerBefore = JSON.stringify(await storedListeners(strangersPost));
    const friendsBefore = JSON.stringify(await storedListeners(friendsPost));
    for (const person of [sam, friend, mate, stranger]) {
      await person.client.from(LISTENS_TABLE).insert({ pick_id: samsPost, user_id: person.id });
      await person.client.from(LISTENS_TABLE).insert({ pick_id: strangersPost, user_id: person.id });
      await person.client.from(LISTENS_TABLE).insert({ pick_id: friendsPost, user_id: person.id });
    }
    await loggedOut.from(LISTENS_TABLE).insert({ pick_id: samsPost, user_id: stranger.id });
    check(
      "Nobody can add listens directly, their own or anyone's",
      JSON.parse(before).length > 0 &&
        JSON.stringify(await storedListeners(samsPost)) === before &&
        JSON.stringify(await storedListeners(strangersPost)) === strangerBefore &&
        JSON.stringify(await storedListeners(friendsPost)) === friendsBefore,
      JSON.stringify(await storedListeners(samsPost)),
    );
    for (const person of [sam, friend, mate, stranger]) {
      await person.client.from(LISTENS_TABLE).update({ pick_id: friendsPost }).eq("pick_id", samsPost);
      await person.client.from(LISTENS_TABLE).update({ user_id: person.id }).eq("pick_id", samsPost);
    }
    await loggedOut.from(LISTENS_TABLE).update({ pick_id: friendsPost }).eq("pick_id", samsPost);
    check(
      "...or change them",
      JSON.parse(before).length > 0 &&
        JSON.stringify(await storedListeners(samsPost)) === before && JSON.stringify(await storedListeners(friendsPost)) === friendsBefore,
    );
    for (const person of [sam, friend, mate, stranger]) {
      await person.client.from(LISTENS_TABLE).delete().eq("pick_id", samsPost);
      await person.client.from(LISTENS_TABLE).delete().eq("user_id", person.id);
    }
    await loggedOut.from(LISTENS_TABLE).delete().eq("pick_id", samsPost);
    check("...or remove them", JSON.stringify(await storedListeners(samsPost)) === before && (await countOf(sam.client, samsPost)) === 2);
  }

  // --- After listening ---------------------------------------------------------------------------
  {
    // A friend of Sam's listens, unfriends Sam, then deletes their account.
    const listener = await createTestPerson("Listener");
    await addFriend(listener, sam.code);
    const { error } = await listen(listener.client, samsPost);
    check(
      "A new friend's listen counts (2 → 3)",
      !error && (await countOf(sam.client, samsPost)) === 3,
      error?.message ?? JSON.stringify(await countOf(sam.client, samsPost)),
    );
    await listener.client.rpc("remove_friend", { p_friend_id: sam.id });
    check(
      "Once they unfriend Sam, their listen still counts (3)",
      !(await areFriends(sam.id, listener.id)) && (await countOf(sam.client, samsPost)) === 3,
      JSON.stringify(await countOf(sam.client, samsPost)),
    );
    const { rows, error: countError } = await countsFor(listener.client, [samsPost]);
    check("...but they no longer get Sam's post's count", !countError && rows.length === 0, countError?.message ?? JSON.stringify(rows));
    await deletePerson(listener);
    check(
      "When a listener's account is deleted, their listen goes (3 → 2)",
      (await countOf(sam.client, samsPost)) === 2 && !(await storedListeners(samsPost)).includes(listener.id),
      JSON.stringify(await countOf(sam.client, samsPost)),
    );
  }
  {
    // Sam listens to the friend's post, then the post is deleted.
    const { error } = await listen(sam.client, friendsPost);
    const recorded = !error && (await countOf(friend.client, friendsPost)) === 1;
    await admin.from("picks").delete().eq("id", friendsPost);
    check(
      "When a post is deleted, its listens go too",
      recorded && (await storedListeners(friendsPost)).length === 0,
      error?.message ?? `recorded: ${recorded}`,
    );
  }
}

// Counts on a profile's picks (post_counts): for each revealed pick the
// caller may see, the total likes, comments and listeners (not the poster).
// The totals are everyone's, including people the caller isn't connected to,
// but only ever as numbers. A stranger's picks, picks for the upcoming
// reveal and unknown IDs get no row. It reuses whoCanSeeWhat()'s Sam (the
// poster), Sam's friend, Sam's group-mate (not connected to the friend) and a
// stranger to Sam. The posts are far in the past (before the listen count
// ones), and the likes, comments and listens are added as the server.
async function postCounts({ sam, friend, groupMate: mate, stranger }) {
  console.log("\nCounts on a profile's picks");
  const WEEK = 7 * DAY;
  const { previous: latest, next } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);
  const postWeek = new Date(latest - 82 * WEEK);
  const unknownId = randomUUID();

  const { data: inserted, error: picksError } = await admin
    .from("picks")
    .insert([
      { ...testPick(postWeek), user_id: sam.id },
      { ...testPick(postWeek), user_id: friend.id },
      { ...testPick(postWeek), user_id: stranger.id },
    ])
    .select("id, user_id");
  if (picksError) throw new Error(`Couldn't add the post count picks: ${picksError.message}`);
  const postOf = (person) => inserted.find((row) => row.user_id === person.id)?.id;
  const samsPost = postOf(sam);
  const friendsPost = postOf(friend);
  const strangersPost = postOf(stranger);

  // Sam's pick for the upcoming reveal (made earlier in the run, or now).
  let samsUpcoming;
  {
    const { data: found } = await admin
      .from("picks")
      .select("id")
      .eq("user_id", sam.id)
      .eq("reveal_at", new Date(next).toISOString())
      .maybeSingle();
    if (found) samsUpcoming = found.id;
    else {
      const { data: made, error } = await admin
        .from("picks")
        .insert({ ...testPick(new Date(next)), user_id: sam.id })
        .select("id")
        .single();
      if (error) throw new Error(`Couldn't add Sam's upcoming pick: ${error.message}`);
      samsUpcoming = made.id;
    }
  }

  // On Sam's post: likes from the friend and the group-mate, three comments
  // (the friend, the group-mate and Sam), and listens from the friend and the
  // group-mate (plus Sam's own, which never counts). One like and one comment
  // on Sam's upcoming pick, which must never come back.
  const added = await Promise.all([
    admin.from("likes").insert([
      { pick_id: samsPost, user_id: friend.id },
      { pick_id: samsPost, user_id: mate.id },
      { pick_id: samsUpcoming, user_id: friend.id },
    ]),
    admin.from("comments").insert([
      { pick_id: samsPost, user_id: friend.id, body: "Great pick" },
      { pick_id: samsPost, user_id: mate.id, body: "Love this" },
      { pick_id: samsPost, user_id: sam.id, body: "Thanks!" },
      { pick_id: samsUpcoming, user_id: friend.id, body: "Too early" },
    ]),
    admin.from(LISTENS_TABLE).insert([
      { pick_id: samsPost, user_id: friend.id },
      { pick_id: samsPost, user_id: mate.id },
      { pick_id: samsPost, user_id: sam.id },
    ]),
  ]);
  const setUpError = added.find((result) => result.error)?.error;
  check("(Set-up) Likes, comments and listens added for the checks below", !setUpError, setUpError?.message);

  const countsFor = async (client, ids) => {
    const { data, error } = await client.rpc("post_counts", { pick_ids: ids });
    return { rows: data ?? [], error };
  };
  const rowFor = (rows, id) => rows.find((row) => row.pick_id === id);
  const numbers = (row) => (row ? `${row.likes}/${row.comments}/${row.listeners}` : "none");
  const ids = [samsPost, friendsPost, strangersPost, samsUpcoming, unknownId];

  {
    const { error } = await loggedOut.rpc("post_counts", { pick_ids: [samsPost] });
    check("Logged-out visitors can't ask for post counts", Boolean(error), "it answered");
  }
  {
    const { rows, error } = await countsFor(sam.client, ids);
    check(
      "Sam gets rows only for the revealed picks they can see (their own and the friend's)",
      !error && rows.length === 2 && Boolean(rowFor(rows, samsPost) && rowFor(rows, friendsPost)),
      error?.message ?? JSON.stringify(rows.map((row) => row.pick_id)),
    );
    check(
      "Sam's own post: 2 likes, 3 comments, 2 listeners (their own listen doesn't count)",
      numbers(rowFor(rows, samsPost)) === "2/3/2",
      numbers(rowFor(rows, samsPost)),
    );
    check("A post with nothing on it gets 0s", numbers(rowFor(rows, friendsPost)) === "0/0/0", numbers(rowFor(rows, friendsPost)));
    check(
      "...each row with only pick_id, likes, comments and listeners (whole numbers), never who",
      rows.length > 0 &&
        rows.every(
          (row) =>
            Object.keys(row).sort().join() === "comments,likes,listeners,pick_id" &&
            [row.likes, row.comments, row.listeners].every(Number.isInteger),
        ) &&
        !JSON.stringify(rows).includes(friend.id) &&
        !JSON.stringify(rows).includes(mate.id),
      JSON.stringify(rows[0]),
    );
  }
  {
    const { rows, error } = await countsFor(friend.client, ids);
    check(
      "Sam's friend gets the full totals (2/3/2), including the group-mate they aren't connected to",
      !error && numbers(rowFor(rows, samsPost)) === "2/3/2",
      error?.message ?? numbers(rowFor(rows, samsPost)),
    );
    check(
      "...but no row for Sam's upcoming pick, a stranger's post or an unknown ID",
      !error &&
        rowFor(rows, samsUpcoming) === undefined &&
        rowFor(rows, strangersPost) === undefined &&
        rowFor(rows, unknownId) === undefined,
      JSON.stringify(rows.map((row) => row.pick_id)),
    );
    const { data: likes } = await friend.client.from("likes").select("user_id").eq("pick_id", samsPost);
    check(
      "...and the likes table gives the friend the same two, the group-mate's included",
      likes?.length === 2 && likes.some((like) => like.user_id === mate.id),
      JSON.stringify(likes),
    );
  }
  {
    const { rows, error } = await countsFor(mate.client, [samsPost, friendsPost]);
    check(
      "Sam's group-mate gets the same totals (2/3/2), and no row for the friend's post (not connected)",
      !error && numbers(rowFor(rows, samsPost)) === "2/3/2" && rowFor(rows, friendsPost) === undefined,
      error?.message ?? JSON.stringify(rows),
    );
  }
  {
    const { rows, error } = await countsFor(stranger.client, [samsPost, friendsPost]);
    const { rows: own } = await countsFor(stranger.client, [strangersPost]);
    check(
      "A stranger gets no row for Sam's or Sam's friend's posts, only for their own (0/0/0)",
      !error && rows.length === 0 && numbers(rowFor(own, strangersPost)) === "0/0/0",
      error?.message ?? `${rows.length} / ${JSON.stringify(own)}`,
    );
  }
  {
    const { rows, error } = await countsFor(sam.client, [samsUpcoming]);
    check("Not even Sam gets a row for their own upcoming pick", !error && rows.length === 0, error?.message ?? JSON.stringify(rows));
  }
  {
    const many = (count) => [samsPost, ...Array.from({ length: count - 1 }, () => randomUUID())];
    const { rows, error } = await countsFor(sam.client, many(200));
    check("200 IDs in one call are fine", !error && numbers(rowFor(rows, samsPost)) === "2/3/2", error?.message);
    const { rows: tooMany, error: refused } = await countsFor(sam.client, many(201));
    check(
      "More than 200 IDs in one call is refused with an error (22023)",
      refused?.code === "22023" && tooMany.length === 0,
      refused ? `${refused.code}: ${refused.message}` : "it answered",
    );
  }

  // Tidy up: the upcoming pick may be used later in the run.
  await admin.from("likes").delete().eq("pick_id", samsUpcoming).eq("user_id", friend.id);
  await admin.from("comments").delete().eq("pick_id", samsUpcoming).eq("body", "Too early");
}

// The admin centre's data (admins, activity_days, timings) and its functions
// (is_admin, record_visit, record_timings, purge_old_timings). Nobody reads
// or writes the tables directly, not even their own rows: only through the
// functions, which only ever write the caller's own rows. It reuses
// whoCanSeeWhat()'s Sam and the friend, group-mate and stranger around Sam,
// plus one new account (an admin, deleted part-way through), to keep logins
// down.
async function adminCentre({ sam, friend, groupMate: mate, stranger }) {
  console.log("\nThe admin centre: admins, visits and timings");
  const gone = await createTestPerson("AdminGone");
  const MINUTE = 60 * 1000;
  // A Brisbane calendar date (UTC+10, no daylight saving), e.g. "2026-12-06".
  const brisbaneDay = (time) => new Date(time + 10 * 60 * MINUTE).toISOString().slice(0, 10);
  const iso = (time) => new Date(time).toISOString();
  const near = (stamp, time, slack = 15_000) => Math.abs(Date.parse(stamp ?? "") - time) <= slack;
  const others = [
    ["a friend", friend],
    ["a group-mate", mate],
    ["a stranger", stranger],
  ];

  // What's really stored, read as the server (ignoring the rules).
  const daysOf = async (person) => {
    const { data } = await admin
      .from("activity_days")
      .select("day, visits, last_seen_at")
      .eq("user_id", person.id)
      .order("day");
    return data ?? [];
  };
  const dayRow = async (person, day) => (await daysOf(person)).find((row) => row.day === day);
  const timingsOf = async (person) => {
    const { data } = await admin
      .from("timings")
      .select("id, kind, ms, ok, detail, recorded_at")
      .eq("user_id", person.id);
    return data ?? [];
  };
  const countOf = async (table, person) => {
    const { count, error } = await admin.from(table).select("*", { count: "exact", head: true }).eq("user_id", person.id);
    return error ? null : count;
  };
  const isAdmin = async (client) => {
    const { data, error } = await client.rpc("is_admin");
    return error ? { error: error.message } : data;
  };
  const moveLastSeen = (person, time) =>
    admin.from("activity_days").update({ last_seen_at: iso(time) }).eq("user_id", person.id);
  const recordVisit = async (person) => (await person.client.rpc("record_visit")).error;
  const recordTimings = (client, events) => client.rpc("record_timings", { p_events: events });
  const timing = (changes = {}) => ({ kind: "song-search", ms: 420, ok: true, detail: null, ...changes });

  // --- Admin accounts --------------------------------------------------------
  {
    const { error } = await admin.from("admins").insert({ user_id: gone.id });
    check("The secret key can add an admin", !error, error?.message);
  }
  {
    check("is_admin() is true for an admin", (await isAdmin(gone.client)) === true, JSON.stringify(await isAdmin(gone.client)));
    const answers = await Promise.all([sam, friend, mate, stranger].map((person) => isAdmin(person.client)));
    check("...and false for anyone else logged in", answers.every((answer) => answer === false), JSON.stringify(answers));
    const loggedOutAnswer = await isAdmin(loggedOut);
    check("...and false for a logged-out visitor", loggedOutAnswer === false, JSON.stringify(loggedOutAnswer));
  }
  {
    const read = async (client) => {
      const { data, error } = await client.from("admins").select("user_id");
      return error ? [] : data;
    };
    const seen = [await read(gone.client), await read(sam.client), await read(stranger.client), await read(loggedOut)];
    check(
      "Nobody can read admins, not even an admin their own row",
      (await countOf("admins", gone)) === 1 && seen.every((rows) => rows.length === 0),
      JSON.stringify(seen),
    );
  }
  {
    await stranger.client.from("admins").insert({ user_id: stranger.id });
    await loggedOut.from("admins").insert({ user_id: friend.id });
    check(
      "Nobody can make themselves (or anyone) an admin",
      (await countOf("admins", stranger)) === 0 && (await countOf("admins", friend)) === 0 && (await isAdmin(stranger.client)) === false,
    );
  }
  {
    const { data: before } = await admin.from("admins").select("added_at").eq("user_id", gone.id).maybeSingle();
    await gone.client.from("admins").update({ added_at: "2000-01-01T00:00:00Z" }).eq("user_id", gone.id);
    const { data: after } = await admin.from("admins").select("added_at").eq("user_id", gone.id).maybeSingle();
    check("An admin can't change their own row", Boolean(before) && after?.added_at === before.added_at, JSON.stringify(after));
    await gone.client.from("admins").delete().eq("user_id", gone.id);
    await stranger.client.from("admins").delete().eq("user_id", gone.id);
    check("...nor can anyone remove it", (await countOf("admins", gone)) === 1);
  }

  // --- Counting visits ----------------------------------------------------------
  {
    const { error } = await loggedOut.rpc("record_visit");
    check("Logged-out visitors can't record a visit", Boolean(error), "it answered");
  }
  {
    const before = await daysOf(sam);
    const error = await recordVisit(sam);
    const rows = await daysOf(sam);
    const today = brisbaneDay(serverNow());
    check(
      "A first visit makes today's row (Brisbane's date) with 1 visit",
      before.length === 0 && !error && rows.length === 1 && rows[0].day === today && rows[0].visits === 1 && near(rows[0].last_seen_at, serverNow()),
      error?.message ?? JSON.stringify(rows),
    );
  }
  {
    const before = await dayRow(sam, brisbaneDay(serverNow()));
    await recordVisit(sam);
    const after = await dayRow(sam, brisbaneDay(serverNow()));
    check(
      "Coming back straight away isn't a new visit",
      after?.visits === 1 && Date.parse(after.last_seen_at) >= Date.parse(before?.last_seen_at ?? ""),
      JSON.stringify(after),
    );
  }
  {
    await moveLastSeen(sam, serverNow() - 29 * MINUTE);
    await recordVisit(sam);
    const after = await dayRow(sam, brisbaneDay(serverNow()));
    check(
      "Coming back after 29 minutes isn't a new visit, but moves last_seen_at to now",
      after?.visits === 1 && near(after.last_seen_at, serverNow()),
      JSON.stringify(after),
    );
  }
  {
    // Exactly 30 minutes, give or take this computer's clock: a second over.
    await moveLastSeen(sam, serverNow() - 30 * MINUTE - 1000);
    await recordVisit(sam);
    const after = await dayRow(sam, brisbaneDay(serverNow()));
    check("Coming back after 30 minutes is a new visit", after?.visits === 2 && near(after.last_seen_at, serverNow()), JSON.stringify(after));
  }
  {
    await moveLastSeen(sam, serverNow() - 3 * 60 * MINUTE);
    await recordVisit(sam);
    const rows = await daysOf(sam);
    check("...and so is coming back hours later, on the same row", rows.length === 1 && rows[0].visits === 3, JSON.stringify(rows));
  }
  {
    // Across Brisbane's midnight with no 30-minute gap: yesterday's row was
    // seen 5 minutes ago, and today has no row yet.
    const today = brisbaneDay(serverNow());
    const yesterday = brisbaneDay(serverNow() - DAY);
    await admin
      .from("activity_days")
      .update({ day: yesterday, last_seen_at: iso(serverNow() - 5 * MINUTE) })
      .eq("user_id", sam.id)
      .eq("day", today);
    await recordVisit(sam);
    const rows = await daysOf(sam);
    const todays = rows.find((row) => row.day === today);
    const yesterdays = rows.find((row) => row.day === yesterday);
    check(
      "Carrying on past midnight makes the new day's row with 0 visits (still active that day)",
      rows.length === 2 && todays?.visits === 0 && near(todays.last_seen_at, serverNow()) && yesterdays?.visits === 3,
      JSON.stringify(rows),
    );
    await moveLastSeen(sam, serverNow() - 60 * MINUTE);
    await recordVisit(sam);
    const later = await daysOf(sam);
    check(
      "...and a new visit later that day counts on the new day's row",
      later.find((row) => row.day === today)?.visits === 1 && later.find((row) => row.day === yesterday)?.visits === 3,
      JSON.stringify(later),
    );
  }
  {
    const samBefore = JSON.stringify(await daysOf(sam));
    const errors = [];
    for (const [, person] of others) errors.push(await recordVisit(person));
    const theirs = await Promise.all(others.map(([, person]) => daysOf(person)));
    check(
      "Others' visits go on their own rows, never on Sam's",
      errors.every((error) => !error) && theirs.every((rows) => rows.length === 1 && rows[0].visits === 1) && JSON.stringify(await daysOf(sam)) === samBefore,
      JSON.stringify(errors),
    );
  }

  // --- Reading and writing activity_days directly --------------------------------
  {
    const read = async (client) => {
      const { data, error } = await client.from("activity_days").select("user_id").eq("user_id", sam.id);
      return error ? 0 : data.length;
    };
    check("Sam can't read even their own activity_days rows", (await daysOf(sam)).length > 0 && (await read(sam.client)) === 0);
    for (const [who, person] of others) check(`...nor can ${who}`, (await read(person.client)) === 0);
    check("...nor a logged-out visitor", (await read(loggedOut)) === 0);
  }
  {
    const samBefore = JSON.stringify(await daysOf(sam));
    const stranded = { day: "2020-01-01", visits: 5, last_seen_at: "2020-01-01T00:00:00Z" };
    await sam.client.from("activity_days").insert({ ...stranded, user_id: sam.id });
    for (const [, person] of others) await person.client.from("activity_days").insert({ ...stranded, user_id: sam.id });
    await loggedOut.from("activity_days").insert({ ...stranded, user_id: sam.id });
    check(
      "Nobody can add activity_days rows directly, their own or anyone's",
      JSON.parse(samBefore).length > 0 && JSON.stringify(await daysOf(sam)) === samBefore,
      JSON.stringify(await daysOf(sam)),
    );
    await sam.client.from("activity_days").update({ visits: 99 }).eq("user_id", sam.id);
    for (const [, person] of others) await person.client.from("activity_days").update({ visits: 99 }).eq("user_id", sam.id);
    await stranger.client.from("activity_days").update({ visits: 99 }).eq("user_id", stranger.id);
    check(
      "...or change them",
      JSON.stringify(await daysOf(sam)) === samBefore && (await daysOf(stranger))[0]?.visits === 1,
    );
    await sam.client.from("activity_days").delete().eq("user_id", sam.id);
    for (const [, person] of others) await person.client.from("activity_days").delete().eq("user_id", sam.id);
    await stranger.client.from("activity_days").delete().eq("user_id", stranger.id);
    check("...or remove them", JSON.stringify(await daysOf(sam)) === samBefore && (await daysOf(stranger)).length === 1);
  }

  // --- Recording timings ------------------------------------------------------------
  {
    const { error } = await recordTimings(loggedOut, [timing()]);
    check("Logged-out visitors can't record timings", Boolean(error), "it answered");
  }
  {
    const sent = [
      timing({ kind: "page-lcp", ms: 1834, detail: "feed" }),
      timing({ kind: "preview-start", ms: 0, ok: false, detail: "deezer" }),
      timing({ kind: "people-search", ms: 120_000 }),
    ];
    const { data, error } = await recordTimings(sam.client, sent);
    const stored = (await timingsOf(sam)).map(({ kind, ms, ok, detail }) => ({ kind, ms, ok, detail }));
    const sortKey = (row) => `${row.kind}${row.ms}`;
    check(
      "record_timings stores each event for the caller, and says how many",
      !error && data === 3 && JSON.stringify(stored.sort((x, y) => sortKey(x).localeCompare(sortKey(y)))) === JSON.stringify([...sent].sort((x, y) => sortKey(x).localeCompare(sortKey(y)))),
      error?.message ?? JSON.stringify({ data, stored }),
    );
    {
      const rows = await timingsOf(sam);
      check("...stamped with when", rows.length === 3 && rows.every((row) => near(row.recorded_at, serverNow())), JSON.stringify(rows.length));
    }
  }
  {
    const before = (await timingsOf(sam)).length;
    const { data, error } = await recordTimings(sam.client, [{ ...timing(), user_id: stranger.id }]);
    check(
      "A timing is always the caller's, whatever the event says",
      !error && data === 1 && (await timingsOf(sam)).length === before + 1 && (await timingsOf(stranger)).length === 0,
      error?.message,
    );
  }
  {
    const kinds = [
      "song-search", "people-search", "preview-start", "page-ttfb", "page-fcp", "page-lcp",
      "song-search-server", "people-search-server", "deezer-preview-server",
    ];
    const { data, error } = await recordTimings(friend.client, kinds.map((kind) => timing({ kind })));
    check("All nine kinds are accepted", !error && data === 9, error?.message ?? JSON.stringify(data));
    const { data: twenty, error: twentyError } = await recordTimings(friend.client, Array.from({ length: 20 }, () => timing()));
    check("20 events at once are accepted", !twentyError && twenty === 20, twentyError?.message ?? JSON.stringify(twenty));
  }
  {
    const before = (await timingsOf(sam)).length;
    const refused = [
      ["no events", []],
      ["21 events", Array.from({ length: 21 }, () => timing())],
      ["an object instead of a list", timing()],
      ["a list of things that aren't events", ["song-search"]],
      ["an unknown kind", [timing(), timing({ kind: "page-cls" })]],
      ["ms of -1", [timing(), timing({ ms: -1 })]],
      ["ms of 120 001", [timing(), timing({ ms: 120_001 })]],
      ["ms that isn't a whole number", [timing(), timing({ ms: 12.5 })]],
      ["ms that's text", [timing(), timing({ ms: "500" })]],
      ["a missing ok", [timing(), { kind: "song-search", ms: 1, detail: null }]],
      ["an ok that isn't true or false", [timing(), timing({ ok: "true" })]],
      ["an empty detail", [timing(), timing({ detail: "" })]],
      ["a 33-character detail", [timing(), timing({ detail: "x".repeat(33) })]],
      ["an upper-case detail", [timing(), timing({ detail: "Home" })]],
      ["a detail with a space", [timing(), timing({ detail: "my page" })]],
    ];
    const answered = [];
    for (const [label, events] of refused) {
      const { error } = await recordTimings(sam.client, events);
      if (!error) answered.push(label);
    }
    check("record_timings refuses a bad batch outright", answered.length === 0, `it took: ${answered.join(", ")}`);
    check("...storing none of it, not even the good events", (await timingsOf(sam)).length === before, `${(await timingsOf(sam)).length} vs ${before}`);
    const { data, error } = await recordTimings(sam.client, [timing({ detail: "x".repeat(32) }), timing({ detail: "page-2" })]);
    check("A detail of up to 32 lower-case letters, digits and dashes is fine", !error && data === 2, error?.message);
  }

  // --- Reading and writing timings directly ----------------------------------------------
  {
    const read = async (client) => {
      const { data, error } = await client.from("timings").select("id").eq("user_id", sam.id);
      return error ? 0 : data.length;
    };
    check("Sam can't read even their own timings", (await timingsOf(sam)).length > 0 && (await read(sam.client)) === 0);
    for (const [who, person] of others) check(`...nor can ${who}`, (await read(person.client)) === 0);
    check("...nor a logged-out visitor", (await read(loggedOut)) === 0);
  }
  {
    const before = JSON.stringify((await timingsOf(sam)).sort((x, y) => String(x.id).localeCompare(String(y.id))));
    const snapshot = async () => JSON.stringify((await timingsOf(sam)).sort((x, y) => String(x.id).localeCompare(String(y.id))));
    const row = { user_id: sam.id, kind: "song-search", ms: 1, ok: true, detail: null };
    for (const client of [sam.client, friend.client, mate.client, stranger.client, loggedOut]) {
      await client.from("timings").insert(row);
    }
    check("Nobody can add timings directly, their own or anyone's", JSON.parse(before).length > 0 && (await snapshot()) === before);
    for (const client of [sam.client, friend.client, mate.client, stranger.client]) {
      await client.from("timings").update({ ms: 99_999 }).eq("user_id", sam.id);
    }
    check("...or change them", (await snapshot()) === before);
    for (const client of [sam.client, friend.client, mate.client, stranger.client]) {
      await client.from("timings").delete().eq("user_id", sam.id);
    }
    check("...or remove them", (await snapshot()) === before);
  }

  // --- Throwing away old timings ---------------------------------------------------------
  {
    const old = { user_id: sam.id, kind: "page-ttfb", ms: 100, ok: true, detail: "purge-old", recorded_at: iso(serverNow() - 91 * DAY) };
    const recent = { ...old, detail: "purge-recent", recorded_at: iso(serverNow() - 89 * DAY) };
    const { error: setUpError } = await admin.from("timings").insert([old, recent]);
    const oldDay = brisbaneDay(serverNow() - 100 * DAY);
    const { error: dayError } = await admin
      .from("activity_days")
      .insert({ user_id: sam.id, day: oldDay, visits: 2, last_seen_at: iso(serverNow() - 100 * DAY) });
    const hasDetail = async (detail) => (await timingsOf(sam)).some((row) => row.detail === detail);

    const refusals = [];
    for (const [who, client] of [["Sam", sam.client], ["an admin", gone.client], ["a stranger", stranger.client], ["a logged-out visitor", loggedOut]]) {
      const { error } = await client.rpc("purge_old_timings");
      if (!error) refusals.push(who);
    }
    check("Only the secret key can throw away old timings", !setUpError && refusals.length === 0, setUpError?.message ?? `it answered ${refusals.join(", ")}`);
    check("...so the old timing is still there after their attempts", await hasDetail("purge-old"));

    const { data, error } = await admin.rpc("purge_old_timings");
    check("purge_old_timings says how many it threw away", !error && typeof data === "number" && data >= 1, error?.message ?? JSON.stringify(data));
    check("...which include timings over 90 days old", !setUpError && !(await hasDetail("purge-old")));
    check("...but not ones under 90 days old", await hasDetail("purge-recent"));
    check(
      "...and never activity_days, however old",
      !dayError && (await dayRow(sam, oldDay))?.visits === 2,
      dayError?.message,
    );
  }

  // --- When an account is deleted --------------------------------------------------------
  {
    await recordVisit(gone);
    await recordTimings(gone.client, [timing()]);
    const before = [await countOf("admins", gone), await countOf("activity_days", gone), await countOf("timings", gone)];
    await deletePerson(gone);
    const after = [await countOf("admins", gone), await countOf("activity_days", gone), await countOf("timings", gone)];
    check(
      "Deleting an account deletes its admins, activity_days and timings rows",
      before.every((count) => count === 1) && after.every((count) => count === 0),
      JSON.stringify({ before, after }),
    );
  }
}

// The admin centre's figures: the admin-only functions behind the Overview
// and Users pages (admin_daily_activity, admin_user_totals, admin_pick_rate,
// admin_users, admin_timing_summary), the cap on record_timings, and three
// follow-ups from part 1's review. To keep logins down (Supabase limits
// them), only one new account logs in: Boss, an admin. whoCanSeeWhat()'s
// friend becomes Boss's friend and its group-mate joins Boss's group, so they
// (with Sam and the stranger) are the callers who must be refused. Three more
// accounts never log in, so they're made with the secret key alone: Alpha
// (Boss's friend, in Boss's group), Beta (deleted part-way through) and Late
// (joined after the made-up reveal below). The secret key backdates them and
// fills in their visits, picks and timings on dates nobody else uses: March
// 2020 for visits and picks, and over a year ahead for timings.
async function adminFigures({ sam, friend, groupMate: mate, stranger }) {
  console.log("\nThe admin centre: figures for the Overview and Users pages");
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const iso = (time) => new Date(time).toISOString();
  // A Brisbane calendar date (UTC+10, no daylight saving), e.g. "2026-12-06".
  const brisbaneDay = (time) => new Date(time + 10 * HOUR).toISOString().slice(0, 10);
  const sameTime = (stamp, time) => Date.parse(stamp ?? "") === Date.parse(time);
  const { previous: latest, next } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);

  // An account made with the secret key that never logs in.
  const createWithoutLogin = async (label) => {
    const { data, error } = await admin.auth.admin.createUser({
      email: `${TEST_EMAIL_PREFIX}${runId}-${label.toLowerCase()}@${TEST_EMAIL_DOMAIN}`,
      password: randomBytes(24).toString("base64url"),
      email_confirm: true,
      user_metadata: { display_name: `Test ${label} ${runId}` },
      app_metadata: { created_by: "radia-server" },
    });
    if (error) throw new Error(`Couldn't create test account ${label}: ${error.message}`);
    createdUserIds.push(data.user.id);
    return { id: data.user.id, label };
  };

  const boss = await createTestPerson("Boss");
  const alpha = await createWithoutLogin("Alpha");
  const beta = await createWithoutLogin("Beta");
  const late = await createWithoutLogin("Late");
  const alphaEmail = `${TEST_EMAIL_PREFIX}${runId}-alpha@${TEST_EMAIL_DOMAIN}`;

  {
    const { error } = await admin.from("admins").insert({ user_id: boss.id });
    if (error) throw new Error(`Couldn't make Boss an admin: ${error.message}`);
  }
  await addFriend(friend, boss.code);
  const { data: groupId } = await boss.client.rpc("create_group", { p_name: `${TEST_GROUP_PREFIX} ${runId} Admin` });
  const { invite_code: inviteCode } = (await groupRow(groupId)) ?? {};
  await joinGroup(mate, inviteCode);
  const connected = [];
  const connect = (label, { error }) => {
    if (error) connected.push(`${label}: ${error.message}`);
  };
  connect("Alpha's friendship", await admin.from("friendships").insert([
    { user_id: alpha.id, friend_id: boss.id },
    { user_id: boss.id, friend_id: alpha.id },
  ]));
  connect("Alpha's group", await admin.from("group_members").insert({ group_id: groupId, user_id: alpha.id }));
  check(
    "(Boss is an admin, with a friend and a group-mate)",
    connected.length === 0 && (await areFriends(friend.id, boss.id)) && (await isMember(groupId, mate.id)),
    connected.join("; "),
  );

  // Everyone who must be refused: a stranger, a friend and a group-mate of an
  // admin, any other logged-in person, and a logged-out visitor.
  const refusedCallers = [
    ["a stranger", stranger.client],
    ["an admin's friend", friend.client],
    ["an admin's group-mate", mate.client],
    ["a logged-in non-admin", sam.client],
    ["a logged-out visitor", loggedOut],
  ];
  const refusals = async (name, args) => {
    const answered = [];
    for (const [who, client] of refusedCallers) {
      const { data, error } = await client.rpc(name, args);
      if (error?.code !== "42501") answered.push(`${who}: ${error ? error.code : `answered ${JSON.stringify(data)?.length ?? 0} characters`}`);
    }
    return answered;
  };
  const asAdmin = (name, args) => boss.client.rpc(name, args);
  const countProfiles = async (filter = (query) => query) => {
    const { count, error } = await filter(admin.from("profiles").select("id", { count: "exact", head: true }));
    return error ? null : count;
  };

  // --- Refused for everyone but admins ------------------------------------------
  {
    const calls = [
      ["admin_daily_activity", { p_from: "2020-03-01", p_to: "2020-03-05" }],
      ["admin_user_totals", undefined],
      ["admin_pick_rate", { p_reveal_at: iso(latest) }],
      ["admin_users", undefined],
      ["admin_timing_summary", { p_since: iso(serverNow() - 7 * DAY) }],
    ];
    for (const [name, args] of calls) {
      const answered = await refusals(name, args);
      check(`${name}() is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors`, answered.length === 0, answered.join("; "));
      const { error } = await asAdmin(name, args);
      check(`...and ${name}() answers for an admin`, !error, error ? `${error.code} ${error.message}` : undefined);
    }
  }

  // --- Setting up the figures -------------------------------------------------------
  // The made-up reveal: Sunday 8 March 2020, 1pm Brisbane.
  const OLD_REVEAL = "2020-03-08T03:00:00.000Z";
  const setUp = [];
  const note = (label, { error }) => {
    if (error) setUp.push(`${label}: ${error.message}`);
  };
  note("Alpha's created_at", await admin.from("profiles").update({ created_at: "2020-03-01T00:00:00.000Z" }).eq("id", alpha.id));
  note("Beta's created_at", await admin.from("profiles").update({ created_at: OLD_REVEAL }).eq("id", beta.id));

  // Totals, before and after backdating Late by 20 days.
  const totals = async () => {
    const { data, error } = await asAdmin("admin_user_totals");
    const row = Array.isArray(data) ? data[0] : data;
    return error ? { error: error.message } : row;
  };
  {
    const before = await totals();
    const expected = {
      total_users: await countProfiles(),
      new_users_7d: await countProfiles((query) => query.gte("created_at", iso(serverNow() - 7 * DAY))),
      new_users_30d: await countProfiles((query) => query.gte("created_at", iso(serverNow() - 30 * DAY))),
    };
    check(
      "admin_user_totals() gives every profile, and those created in the last 7 and 30 days",
      Boolean(before) && Object.keys(before).sort().join() === "new_users_30d,new_users_7d,total_users" &&
        before.total_users === expected.total_users && before.new_users_7d === expected.new_users_7d && before.new_users_30d === expected.new_users_30d,
      JSON.stringify({ got: before, expected }),
    );
    note("Late's created_at", await admin.from("profiles").update({ created_at: iso(serverNow() - 20 * DAY) }).eq("id", late.id));
    const after = await totals();
    check(
      "...so someone who joined 20 days ago leaves the 7-day count but not the 30-day one",
      after?.total_users === before?.total_users && after?.new_users_7d === before?.new_users_7d - 1 && after?.new_users_30d === before?.new_users_30d,
      JSON.stringify({ before, after }),
    );
  }

  // Picks: Alpha at the made-up reveal, the latest real one and the upcoming
  // one; Beta at the made-up reveal; Late at the made-up reveal (joined after it).
  const { data: picks, error: picksError } = await admin
    .from("picks")
    .insert([
      { ...testPick(new Date(OLD_REVEAL), { track_name: "Admin secret song", caption: "Admin secret caption" }), user_id: alpha.id },
      { ...testPick(new Date(latest), { track_name: "Admin secret song", caption: "Admin secret caption" }), user_id: alpha.id },
      { ...testPick(new Date(next), { track_name: "Admin secret song", caption: "Admin secret caption" }), user_id: alpha.id },
      { ...testPick(new Date(OLD_REVEAL), { track_name: "Admin secret song", caption: "Admin secret caption" }), user_id: beta.id },
      { ...testPick(new Date(OLD_REVEAL), { track_name: "Admin secret song", caption: "Admin secret caption" }), user_id: late.id },
    ])
    .select("id, user_id, reveal_at");
  if (picksError) setUp.push(`picks: ${picksError.message}`);
  const betaPick = picks?.find((pick) => pick.user_id === beta.id)?.id;
  const alphaOldPick = picks?.find((pick) => pick.user_id === alpha.id && sameTime(pick.reveal_at, OLD_REVEAL))?.id;
  // Alpha likes two picks and writes one comment.
  note("likes", await admin.from("likes").insert([
    { pick_id: betaPick, user_id: alpha.id },
    { pick_id: picks?.find((pick) => pick.user_id === late.id)?.id, user_id: alpha.id },
  ]));
  note("comment", await admin.from("comments").insert({ pick_id: betaPick, user_id: alpha.id, body: "Admin secret comment" }));
  note("Beta's like", await admin.from("likes").insert({ pick_id: alphaOldPick, user_id: beta.id }));

  // Visits: March 2020 for the daily chart, and Alpha's recent days.
  const now = serverNow();
  note("activity_days", await admin.from("activity_days").insert([
    { user_id: alpha.id, day: "2020-03-02", visits: 3, last_seen_at: "2020-03-02T05:00:00.000Z" },
    { user_id: beta.id, day: "2020-03-02", visits: 1, last_seen_at: "2020-03-02T06:00:00.000Z" },
    { user_id: alpha.id, day: "2020-03-04", visits: 0, last_seen_at: "2020-03-04T05:00:00.000Z" },
    { user_id: alpha.id, day: brisbaneDay(now), visits: 3, last_seen_at: iso(now - 5 * MINUTE) },
    { user_id: alpha.id, day: brisbaneDay(now - 6 * DAY), visits: 2, last_seen_at: iso(now - 6 * DAY) },
    { user_id: alpha.id, day: brisbaneDay(now - 7 * DAY), visits: 4, last_seen_at: iso(now - 7 * DAY) },
    { user_id: alpha.id, day: brisbaneDay(now - 29 * DAY), visits: 5, last_seen_at: iso(now - 29 * DAY) },
    { user_id: alpha.id, day: brisbaneDay(now - 30 * DAY), visits: 10, last_seen_at: iso(now - 30 * DAY) },
  ]));
  check("(Setting up the admin figures with the secret key worked)", setUp.length === 0, setUp.join("; "));

  // --- admin_daily_activity ------------------------------------------------------------
  const daily = async (from, to) => {
    const { data, error } = await asAdmin("admin_daily_activity", { p_from: from, p_to: to });
    return error ? { error: error.code } : data;
  };
  {
    const rows = await daily("2020-03-01", "2020-03-05");
    const expected = [
      { day: "2020-03-01", active_users: 0, visits: 0 },
      { day: "2020-03-02", active_users: 2, visits: 4 },
      { day: "2020-03-03", active_users: 0, visits: 0 },
      { day: "2020-03-04", active_users: 1, visits: 0 },
      { day: "2020-03-05", active_users: 0, visits: 0 },
    ];
    check(
      "admin_daily_activity() gives every day in order, with who was active and their visits, and zeros for empty days",
      isDeepStrictEqual(rows, expected),
      JSON.stringify(rows),
    );
  }
  {
    const rows = await daily("2020-03-02", "2020-03-02");
    check("...one row for a one-day range", isDeepStrictEqual(rows, [{ day: "2020-03-02", active_users: 2, visits: 4 }]), JSON.stringify(rows));
  }
  {
    // Nobody else has activity before March 2020, so the earliest day is Alpha's and Beta's 2 March.
    const rows = await daily(null, "2020-03-05");
    check(
      "...and with no start date, it starts from the earliest recorded day",
      Array.isArray(rows) && rows.length === 4 && rows[0].day === "2020-03-02" && rows[3].day === "2020-03-05" &&
        rows[0].active_users === 2 && rows[2].active_users === 1 && rows[1].visits === 0,
      JSON.stringify(rows),
    );
  }
  {
    const refused = [
      ["no end date", await daily("2020-03-01", null)],
      ["an end before the start", await daily("2020-03-05", "2020-03-04")],
      ["a range of over 3 660 days", await daily("2009-01-01", "2020-03-05")],
    ];
    const wrong = refused.filter(([, answer]) => answer?.error !== "22023").map(([label, answer]) => `${label}: ${JSON.stringify(answer).slice(0, 80)}`);
    check("...and refuses (22023) no end date, an end before the start, or a range over 3 660 days", wrong.length === 0, wrong.join("; "));
  }

  // --- admin_pick_rate ----------------------------------------------------------------
  const pickRate = async (revealAt) => {
    const { data, error } = await asAdmin("admin_pick_rate", { p_reveal_at: revealAt });
    const row = Array.isArray(data) ? data[0] : data;
    return error ? { error: error.code } : row;
  };
  {
    const rate = await pickRate(OLD_REVEAL);
    const eligible = await countProfiles((query) => query.lte("created_at", OLD_REVEAL));
    check(
      "admin_pick_rate() counts accounts created at or before the reveal, and how many of them picked",
      Boolean(rate) && Object.keys(rate).sort().join() === "eligible,picked" && rate.eligible === eligible && eligible >= 2 && rate.picked === 2,
      JSON.stringify({ got: rate, eligible }),
    );
    check("...leaving out someone who joined after the reveal, even with a pick", rate?.picked === 2);
    const text = JSON.stringify(rate ?? {});
    check("...without names or songs", typeof rate?.eligible === "number" && !/Admin secret|Test (Alpha|Beta|Late)/.test(text) && !text.includes(alpha.id), text);
  }
  {
    const rate = await pickRate(iso(next));
    const total = await countProfiles();
    const { count: pickedSoFar } = await admin.from("picks").select("id", { count: "exact", head: true }).eq("reveal_at", iso(next));
    check(
      "...and for the upcoming reveal, picks so far among every account",
      rate?.eligible === total && rate?.picked === pickedSoFar && pickedSoFar >= 1,
      JSON.stringify({ got: rate, total, pickedSoFar }),
    );
  }

  // --- admin_users ---------------------------------------------------------------------
  const usersList = async () => {
    const { data, error } = await asAdmin("admin_users");
    return error ? { error: error.code } : data;
  };
  {
    // Alpha's stored activity score (normally set by the daily refresh).
    const { error: scoreError } = await admin.from("profiles").update({ activity_score: 37.5 }).eq("id", alpha.id);
    if (scoreError) throw new Error(`Setting Alpha's activity score failed: ${scoreError.message}`);
    const rows = await usersList();
    const list = Array.isArray(rows) ? rows : [];
    const row = list.find((entry) => entry.user_id === alpha.id);
    const columns =
      "activity_score,comments,created_at,display_name,eligible_picked,eligible_reveals,first_reveal_picked,friends,golden_given,golden_received,groups,last_seen_at,likes,mix_answers,mix_listens,picks,playbacks,recent_picked,recent_reveals,reveals_since_pick,sign_up_method,spotify_opens,streak,tracked_opened,tracked_picks,user_id,visits_30d,visits_7d";
    const expectedFriends = 1 + (ownerId && ownerId !== alpha.id ? 1 : 0);
    check(
      "admin_users() gives one row per profile, with exactly the agreed columns",
      list.length === (await countProfiles()) && new Set(list.map((entry) => entry.user_id)).size === list.length && Boolean(row) &&
        Object.keys(row).sort().join() === columns,
      JSON.stringify({ rows: list.length, columns: row ? Object.keys(row).sort().join() : rows }),
    );
    check(
      "...with the name, sign-up method (email) and when they joined",
      row?.display_name === `Test Alpha ${runId}` && row?.sign_up_method === "email" && sameTime(row?.created_at, "2020-03-01T00:00:00.000Z"),
      JSON.stringify(row && { name: row.display_name, method: row.sign_up_method, created: row.created_at }),
    );
    check("...last seen at their latest last_seen_at", sameTime(row?.last_seen_at, iso(now - 5 * MINUTE)), row?.last_seen_at);
    check("...their stored activity score", Number(row?.activity_score) === 37.5, JSON.stringify(row?.activity_score));
    check(
      "...visits on the last 7 and last 30 Brisbane dates, today included",
      row?.visits_7d === 5 && row?.visits_30d === 14,
      JSON.stringify(row && { d7: row.visits_7d, d30: row.visits_30d }),
    );
    check(
      "...friends, groups, likes given and comments written",
      row?.friends === expectedFriends && row?.groups === 1 && row?.likes === 2 && row?.comments === 1,
      JSON.stringify(row && { friends: row.friends, groups: row.groups, likes: row.likes, comments: row.comments, expectedFriends }),
    );
    check("...and only picks whose reveal has passed (not the upcoming one)", row?.picks === 2, JSON.stringify(row?.picks));
    const lateRow = list.find((entry) => entry.user_id === late.id);
    check("...and null last seen, with zero visits and a score of 0, for someone with no activity", lateRow?.last_seen_at === null && lateRow?.visits_7d === 0 && lateRow?.visits_30d === 0 && Number(lateRow?.activity_score) === 0, JSON.stringify(lateRow && { seen: lateRow.last_seen_at, d7: lateRow.visits_7d, score: lateRow.activity_score }));
    const text = JSON.stringify(list);
    check(
      "...and never email addresses, songs, captions or comment text",
      list.length > 0 && !text.includes(alphaEmail) && !text.includes(TEST_EMAIL_DOMAIN) && !/Admin secret/.test(text),
    );
  }

  // --- admin_timing_summary -------------------------------------------------------------
  {
    // Late's timings, over a year ahead so nobody else's fall in the window.
    const since = serverNow() + 400 * DAY;
    const at = (offset) => iso(since + offset);
    const row = (kind, ms, ok, offset = HOUR) => ({ user_id: late.id, kind, ms, ok, detail: null, recorded_at: at(offset) });
    const { error } = await admin.from("timings").insert([
      ...[100, 200, 300, 400, 500, 600, 700, 800, 900, 1000].map((ms) => row("song-search", ms, true)),
      row("song-search", 5000, false),
      row("song-search", 6000, false),
      row("song-search", 100_000, true, -HOUR), // before the window
      row("preview-start", 3000, false),
      row("preview-start", 4000, false),
      row("page-lcp", 1, true),
      row("page-lcp", 2, true),
      row("page-lcp", 4, true),
      row("people-search", 50, true, -HOUR), // before the window
    ]);
    const { data, error: summaryError } = await asAdmin("admin_timing_summary", { p_since: at(0) });
    const byKind = Object.fromEntries((Array.isArray(data) ? data : []).map((entry) => [entry.kind, entry]));
    check(
      "admin_timing_summary() gives one row per kind with timings since then",
      !error && !summaryError && Array.isArray(data) && Object.keys(byKind).sort().join() === "page-lcp,preview-start,song-search",
      error?.message ?? summaryError?.message ?? JSON.stringify(data),
    );
    check(
      "...with successful samples, failures, and p50, p90, p95 and p99 of the successful ones (rounded)",
      isDeepStrictEqual(byKind["song-search"], { kind: "song-search", samples: 10, failures: 2, p50: 550, p90: 910, p95: 955, p99: 991 }) &&
        isDeepStrictEqual(byKind["page-lcp"], { kind: "page-lcp", samples: 3, failures: 0, p50: 2, p90: 4, p95: 4, p99: 4 }),
      JSON.stringify([byKind["song-search"], byKind["page-lcp"]]),
    );
    check(
      "...and null percentiles for a kind with only failures",
      isDeepStrictEqual(byKind["preview-start"], { kind: "preview-start", samples: 0, failures: 2, p50: null, p90: null, p95: null, p99: null }),
      JSON.stringify(byKind["preview-start"]),
    );
  }

  // --- The rate cap on record_timings ----------------------------------------------------
  {
    const timing = { kind: "song-search", ms: 420, ok: true, detail: null };
    const batch = (size) => Array.from({ length: size }, () => timing);
    const stored = async (person) => {
      const { count } = await admin.from("timings").select("id", { count: "exact", head: true }).eq("user_id", person.id);
      return count;
    };
    const preload = (person, size, ago) =>
      admin.from("timings").insert(Array.from({ length: size }, () => ({ ...timing, user_id: person.id, recorded_at: iso(serverNow() - ago) })));
    // The group-mate and the stranger may have recorded timings earlier in
    // this run: move those out of the last hour first, so the counts below
    // are exact. Then the group-mate gets 190 in the last hour and 50 from
    // 61 minutes ago, and Beta (someone else) 100 in the last hour.
    const errors = [
      (await admin.from("timings").update({ recorded_at: iso(serverNow() - 2 * HOUR) }).in("user_id", [mate.id, stranger.id])).error,
      (await preload(mate, 190, 10 * MINUTE)).error,
      (await preload(mate, 50, 61 * MINUTE)).error,
      (await preload(beta, 100, 5 * MINUTE)).error,
    ].filter(Boolean);
    const { data, error } = await mate.client.rpc("record_timings", { p_events: batch(10) });
    check(
      "record_timings() allows exactly 200 in the last hour, counting only the caller's own and not those 61 minutes old",
      errors.length === 0 && !error && data === 10,
      errors[0]?.message ?? (error ? `${error.code} ${error.message}` : JSON.stringify(data)),
    );
    const before = await stored(mate);
    const { error: overError } = await mate.client.rpc("record_timings", { p_events: batch(1) });
    check("...refuses (54000) a batch that would make 201", overError?.code === "54000", overError ? overError.code : "it was stored");
    check("...storing none of it", (await stored(mate)) === before, `${await stored(mate)} vs ${before}`);

    const strangerBefore = await stored(stranger);
    const { error: preloadError } = await preload(stranger, 195, 30 * MINUTE);
    const { error: tooMany } = await stranger.client.rpc("record_timings", { p_events: batch(10) });
    check(
      "...refuses a whole batch that would go over, even part of which would fit",
      !preloadError && tooMany?.code === "54000" && (await stored(stranger)) === strangerBefore + 195,
      preloadError?.message ?? (tooMany ? tooMany.code : "it was stored"),
    );

    const { error: bossPreload } = await preload(boss, 200, 20 * MINUTE);
    const { error: bossError } = await boss.client.rpc("record_timings", { p_events: batch(1) });
    check("...and applies to admins too", !bossPreload && bossError?.code === "54000", bossPreload?.message ?? (bossError ? bossError.code : "it was stored"));
  }

  // --- Follow-ups from part 1's review -----------------------------------------------------
  {
    const { error: firstError } = await sam.client.rpc("record_visit");
    const today = brisbaneDay(serverNow());
    const todays = async () => {
      const { data } = await admin.from("activity_days").select("visits").eq("user_id", sam.id).eq("day", today).maybeSingle();
      return data?.visits ?? null;
    };
    const { error: moveError } = await admin
      .from("activity_days")
      .update({ last_seen_at: iso(serverNow() - 31 * MINUTE) })
      .eq("user_id", sam.id);
    const before = await todays();
    const results = await Promise.all([sam.client.rpc("record_visit"), sam.client.rpc("record_visit")]);
    const after = await todays();
    check(
      "Two record_visit() calls at once after a 30-minute gap count one visit",
      !firstError && !moveError && results.every((result) => !result.error) && before !== null && after === before + 1,
      JSON.stringify({ before, after }),
    );
  }
  {
    const timingsOf = async (person) => {
      const { count } = await admin.from("timings").select("id", { count: "exact", head: true }).eq("user_id", person.id);
      return count;
    };
    const samBefore = await timingsOf(sam);
    const strangerBefore = await timingsOf(stranger);
    const { data, error } = await sam.client.rpc("record_timings", {
      p_events: [{ kind: "people-search", ms: 300, ok: true, detail: null, user_id: stranger.id }],
    });
    check(
      "A user_id inside a timing event is ignored: it's stored as the caller's",
      !error && data === 1 && (await timingsOf(sam)) === samBefore + 1 && (await timingsOf(stranger)) === strangerBefore,
      error?.message,
    );
    const answered = [];
    for (const [label, detail] of [["an accented letter (é)", "café"], ["ß", "straße"], ["a trailing newline", "home\n"]]) {
      const { error: detailError } = await sam.client.rpc("record_timings", {
        p_events: [{ kind: "page-lcp", ms: 100, ok: true, detail }],
      });
      if (!detailError) answered.push(label);
    }
    check(
      "record_timings() refuses a detail with an accented letter, ß or a trailing newline",
      answered.length === 0 && (await timingsOf(sam)) === samBefore + 1,
      `it took: ${answered.join(", ")}`,
    );
  }

  // --- A deleted account disappears from every figure ------------------------------------------
  {
    await deletePerson(beta);
    const rows = await usersList();
    const list = Array.isArray(rows) ? rows : [];
    const day = await daily("2020-03-02", "2020-03-02");
    const rate = await pickRate(OLD_REVEAL);
    const eligible = await countProfiles((query) => query.lte("created_at", OLD_REVEAL));
    check(
      "Deleting an account takes it out of admin_users(), the daily figures and the pick rate",
      list.length > 0 && !list.some((entry) => entry.user_id === beta.id) &&
        isDeepStrictEqual(day, [{ day: "2020-03-02", active_users: 1, visits: 3 }]) &&
        rate?.picked === 1 && rate?.eligible === eligible,
      JSON.stringify({ day, rate, eligible }),
    );
    const alphaRow = list.find((entry) => entry.user_id === alpha.id);
    check("...and from others' counts (Alpha's likes keep only the like on a pick still there)", alphaRow?.likes === 1 && alphaRow?.comments === 0, JSON.stringify(alphaRow && { likes: alphaRow.likes, comments: alphaRow.comments }));
  }

  // adminPerformance() carries on with Boss (still an admin, with a friend and
  // a group-mate) and Late (never logs in), to keep logins down.
  return { boss, late };
}

// Golden records (golden_records and its functions): each week, one person's
// favourite of the songs other people picked. People never write to the table:
// give_golden_record() and take_back_golden_record() do, always as the caller.
// It reuses whoCanSeeWhat()'s Sam, the friend, the group-mate (not connected to
// the friend) and the stranger, and adminFigures()'s Boss (an admin, connected
// to the friend and the group-mate but not to Sam), plus accounts that never
// log in. Their picks are for a reveal of this run's own, two days ago to the
// second, and are removed at the end.
//
// claim_golden_record_notifications() takes the time it's asked about, so a
// choice is made to have "stood" by asking about a later time. That also claims
// any other golden records on the shared test project, so those are released
// again straight away. It's skipped on the live database.
async function goldenRecords(seeing, figures) {
  console.log("\nGolden records");
  const made = { picks: [] };
  try {
    await goldenRecordsChecks(seeing, figures, made);
  } catch (error) {
    check("The golden record checks ran to the end", false, error.message);
  }
  // As it was, for the checks after these.
  if (made.picks.length > 0) await admin.from("picks").delete().in("id", made.picks);
  if (!(await areFriends(seeing.friend.id, figures.boss.id))) await addFriend(seeing.friend, figures.boss.code);
}

async function goldenRecordsChecks({ sam, friend, groupMate: mate, stranger }, { boss }, made) {
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const WEEK = 7 * DAY;
  const TABLE = "golden_records";
  const READABLE = ["user_id", "pick_id", "reveal_at", "chosen_at"];
  // Turned away because it doesn't exist, rather than by it.
  const NOT_THERE = ["PGRST202", "PGRST204", "PGRST205", "42P01", "42703", "42883"];
  const refused = (error) => Boolean(error) && !NOT_THERE.includes(error.code);
  const why = (error) => (error ? `${error.code}: ${error.message}` : "no error");
  const iso = (time) => new Date(time).toISOString();
  const brisbaneDay = (time) => new Date(time + 10 * HOUR).toISOString().slice(0, 10);
  const same = (one, other) => isDeepStrictEqual(one, other);
  const everyoneElse = [
    ["a stranger", stranger.client],
    ["a friend", friend.client],
    ["a group-mate", mate.client],
    ["the pick's owner", sam.client],
    ["a logged-out visitor", loggedOut],
  ];

  const give = async (person, pickId) => (await person.client.rpc("give_golden_record", { p_pick_id: pickId })).error;
  const takeBack = async (person, pickId) => (await person.client.rpc("take_back_golden_record", { p_pick_id: pickId })).error;
  // What's really stored, read as the server: every column.
  const storedFor = async (person, revealAt) => {
    const { data } = await admin.from(TABLE).select("*").eq("user_id", person.id).eq("reveal_at", iso(revealAt));
    return data ?? [];
  };
  const choiceOf = async (person, revealAt) => (await storedFor(person, revealAt)).map((row) => row.pick_id).join();
  const countsFor = async (client, ids) => {
    const { data, error } = await client.rpc("golden_record_counts", { pick_ids: ids });
    return { error, total: (id) => data?.find((row) => row.pick_id === id)?.golden_records ?? null, rows: data ?? [] };
  };
  const giversSeen = async (client, pickId) => {
    const { data, error } = await client.from(TABLE).select(READABLE.join()).eq("pick_id", pickId);
    return error ? (NOT_THERE.includes(error.code) ? [why(error)] : []) : data.map((row) => row.user_id).sort();
  };

  // --- The picks --------------------------------------------------------------------------------
  const W = Math.floor((serverNow() - 2 * DAY) / 1000) * 1000; // this run's own reveal
  const UPCOMING = W + 5 * DAY;
  const addPick = async (person, revealAt) => {
    const { data, error } = await admin.from("picks").insert({ ...testPick(new Date(revealAt)), user_id: person.id }).select("id").single();
    if (error) throw new Error(`Couldn't add a pick for ${person.label}: ${error.message}`);
    made.picks.push(data.id);
    return data.id;
  };
  const sams = await addPick(sam, W);
  const friends = await addPick(friend, W);
  const mates = await addPick(mate, W);
  const strangers = await addPick(stranger, W);
  const bosses = await addPick(boss, W);
  const samsUpcoming = await addPick(sam, UPCOMING);

  // Admin figures before any are given, for the checks at the end.
  const today = brisbaneDay(serverNow());
  const daily = async (from, to) => {
    const { data, error } = await boss.client.rpc("admin_daily_golden_records", { p_from: from, p_to: to });
    return error ? why(error) : data.reduce((total, row) => total + row.golden_records, 0);
  };
  const todayOn = [brisbaneDay(serverNow()), brisbaneDay(serverNow() + DAY)];
  const givenBefore = await daily(...todayOn);

  // --- Who may give one ---------------------------------------------------------------------------
  const startedGiving = serverNow();
  {
    const errors = [await give(friend, sams), await give(mate, sams), await give(sam, friends), await give(boss, friends)];
    check(
      "Friends and group-mates can give a golden record on a revealed pick",
      errors.every((error) => !error) &&
        same([await choiceOf(friend, W), await choiceOf(mate, W), await choiceOf(sam, W), await choiceOf(boss, W)], [sams, sams, friends, friends]),
      errors.filter(Boolean).map(why).join("; "),
    );
  }
  {
    const error = await give(stranger, sams);
    check("A stranger can't give one on it (42501)", error?.code === "42501" && (await choiceOf(stranger, W)) === "", why(error));
  }
  {
    const { error } = await loggedOut.rpc("give_golden_record", { p_pick_id: sams });
    const { error: back } = await loggedOut.rpc("take_back_golden_record", { p_pick_id: sams });
    check("A logged-out visitor can't give one or take one back", refused(error) && refused(back), `${why(error)}; ${why(back)}`);
  }
  {
    const error = await give(sam, sams);
    check("Nobody can give their own pick one (42501), and it leaves the one they've given", error?.code === "42501" && (await choiceOf(sam, W)) === friends, why(error));
  }
  {
    const answers = [
      ["a friend", await give(friend, samsUpcoming)],
      ["a group-mate", await give(mate, samsUpcoming)],
      ["a stranger", await give(stranger, samsUpcoming)],
      ["its owner", await give(sam, samsUpcoming)],
    ].filter(([, error]) => error?.code !== "42501");
    const { data } = await admin.from(TABLE).select("user_id").eq("pick_id", samsUpcoming);
    check(
      "Before the reveal nobody can give one, the pick's owner included (42501)",
      answers.length === 0 && data?.length === 0,
      answers.map(([who, error]) => `${who}: ${why(error)}`).join("; "),
    );
  }

  // --- Who sees them, and the totals ----------------------------------------------------------------
  {
    const seen = {
      owner: await giversSeen(sam.client, sams),
      friend: await giversSeen(friend.client, sams),
      mate: await giversSeen(mate.client, sams),
      stranger: await giversSeen(stranger.client, sams),
      connectedToTheGivers: await giversSeen(boss.client, sams),
      loggedOut: await giversSeen(loggedOut, sams),
    };
    const expected = { owner: [friend.id, mate.id].sort(), friend: [friend.id, mate.id].sort(), mate: [friend.id, mate.id].sort(), stranger: [], connectedToTheGivers: [], loggedOut: [] };
    check("The pick's owner sees every golden record on it, including one from a friend and one from a group-mate", same(seen.owner, expected.owner), JSON.stringify(seen.owner));
    check(
      "...and so do a friend and a group-mate, though they aren't connected to each other",
      same([seen.friend, seen.mate], [expected.friend, expected.mate]),
      JSON.stringify([seen.friend, seen.mate]),
    );
    check(
      "Strangers see none, nor does someone connected to the givers but not to the pick's owner, nor a logged-out visitor",
      same([seen.stranger, seen.connectedToTheGivers, seen.loggedOut], [[], [], []]),
      JSON.stringify(seen),
    );
    // Boss's pick, which the friend can see: the friend isn't connected to the giver.
    await give(mate, bosses);
    check(
      "You see every golden record on a pick you can see, connected to the giver or not",
      same(await giversSeen(boss.client, bosses), [mate.id]) && same(await giversSeen(friend.client, bosses), [mate.id]) && same(await giversSeen(friend.client, friends), [sam.id, boss.id].sort()),
      JSON.stringify([await giversSeen(boss.client, bosses), await giversSeen(friend.client, friends)]),
    );
    await give(mate, sams);
  }
  {
    const ids = [sams, mates, strangers, samsUpcoming];
    const [owner, asFriend, asMate, asStranger, asBoss] = [
      await countsFor(sam.client, ids),
      await countsFor(friend.client, ids),
      await countsFor(mate.client, ids),
      await countsFor(stranger.client, ids),
      await countsFor(boss.client, ids),
    ];
    check(
      "The total is the same for the owner, a friend and a group-mate, whoever they're connected to",
      same([owner.total(sams), asFriend.total(sams), asMate.total(sams)], [2, 2, 2]),
      JSON.stringify([owner, asFriend, asMate].map(({ error, rows }) => error?.code ?? rows)),
    );
    check("A pick with none gets 0", owner.total(mates) === 0 && asMate.total(mates) === 0, JSON.stringify(owner.rows));
    check(
      "Nobody gets a total for a pick they can't see: a stranger, a friend of a friend, or a friend asking about a group-mate's",
      !asStranger.error && !asBoss.error && !asFriend.error && same([asStranger.total(sams), asBoss.total(sams), asFriend.total(mates), asFriend.total(strangers)], [null, null, null, null]) && asStranger.total(strangers) === 0,
      JSON.stringify([asStranger, asBoss, asFriend].map(({ error, rows }) => error?.code ?? rows)),
    );
    check(
      "Nobody gets a total for a pick that isn't revealed, its owner included",
      !owner.error && same([owner, asFriend, asMate].map(({ total }) => total(samsUpcoming)), [null, null, null]),
      JSON.stringify(owner.rows),
    );
    check(
      "The totals hold only the pick's ID and a whole number, never who",
      owner.rows.length > 0 && owner.rows.every((row) => same(Object.keys(row).sort(), ["golden_records", "pick_id"]) && Number.isInteger(row.golden_records)),
      JSON.stringify(owner.rows[0]),
    );
    const { error } = await loggedOut.rpc("golden_record_counts", { pick_ids: [sams] });
    check("A logged-out visitor can't ask for totals", refused(error), why(error));
    const many = (count) => [sams, ...Array.from({ length: count - 1 }, () => randomUUID())];
    const [most, tooMany] = [await countsFor(sam.client, many(200)), await countsFor(sam.client, many(201))];
    check("200 picks can be asked about at once, and more are refused (22023)", most.total(sams) === 2 && tooMany.error?.code === "22023", `${why(most.error)}; ${why(tooMany.error)}`);
  }

  // --- Only through the functions, and what's never readable ------------------------------------------
  {
    const [row] = await storedFor(friend, W);
    const hidden = Object.keys(row ?? {}).filter((column) => !READABLE.includes(column));
    const readable = [];
    for (const column of hidden) {
      for (const [who, client] of everyoneElse) {
        const { error } = await client.from(TABLE).select(column).limit(1);
        if (!refused(error)) readable.push(`${column} (${who})`);
      }
    }
    check("When it was given, and whether it's been announced, can't be read by anyone through the API", hidden.length > 0 && readable.length === 0, readable.join("; ") || "no such columns");

    const direct = [];
    for (const [who, client] of everyoneElse) {
      await client.from(TABLE).insert({ user_id: stranger.id, pick_id: sams, reveal_at: iso(W) });
      if (who === "a stranger") await client.from(TABLE).insert({ user_id: stranger.id, pick_id: strangers, reveal_at: iso(W) });
      await client.from(TABLE).update({ pick_id: bosses }).eq("user_id", friend.id);
      await client.from(TABLE).update({ chosen_at: iso(W) }).eq("user_id", friend.id);
      await client.from(TABLE).delete().eq("user_id", friend.id);
      if ((await storedFor(stranger, W)).length > 0) direct.push(`${who} added one`);
      if (!same(await storedFor(friend, W), [row])) direct.push(`${who} changed or deleted one`);
    }
    check("Nobody can add, change or delete one directly, their own included", Boolean(row) && direct.length === 0, direct.join("; ") || "nothing was stored");
  }

  // --- One a week: moving and taking back ---------------------------------------------------------------
  {
    const [before] = await storedFor(friend, W);
    const error = await give(friend, sams);
    check("Giving it to the pick it's already on changes nothing", !error && Boolean(before) && same(await storedFor(friend, W), [before]), why(error));
  }
  let givenColumn; // the column that says when it was first given, whatever it's called
  {
    // It's made to have been first given at 6am in Brisbane on the 1st of last
    // month, which in UTC is still the day, and the month, before.
    const [year, month] = today.split("-").map(Number);
    const lastMonth = Date.UTC(year, month - 2, 0, 20);
    const day = brisbaneDay(lastMonth);
    const dayBefore = brisbaneDay(lastMonth - DAY);
    const [row] = await storedFor(friend, W);
    givenColumn = Object.entries(row ?? {}).find(([column, value]) => !READABLE.includes(column) && typeof value === "string" && Date.parse(value) >= startedGiving - MINUTE)?.[0];
    const wasThen = await daily(day, day);
    const wasBefore = await daily(dayBefore, dayBefore);
    if (givenColumn) await admin.from(TABLE).update({ [givenColumn]: iso(lastMonth) }).eq("user_id", friend.id).eq("reveal_at", iso(W));
    const error = await give(friend, bosses);
    const counts = await countsFor(sam.client, [sams]);
    const rows = await storedFor(friend, W);
    check(
      "Giving it to another pick moves it: still one that week, and the totals follow",
      !error && rows.length === 1 && rows[0].pick_id === bosses && counts.total(sams) === 1 && (await countsFor(boss.client, [bosses])).total(bosses) === 1,
      `${why(error)}; ${JSON.stringify(rows)}`,
    );
    check(
      "A move keeps the day it was first given, which the daily figures count it on",
      Boolean(givenColumn) && typeof wasThen === "number" && (await daily(day, day)) === wasThen + 1,
      givenColumn ? `${wasThen} before, ${await daily(day, day)} after` : "no column says when it was given",
    );
    check(
      "...which is the day in Brisbane, not in UTC",
      Boolean(givenColumn) && typeof wasBefore === "number" && (await daily(dayBefore, dayBefore)) === wasBefore && (await daily(dayBefore, day)) === wasBefore + wasThen + 1,
      `the day before: ${wasBefore} before, ${await daily(dayBefore, dayBefore)} after`,
    );
    check("...and moving it updates when it was chosen", Date.parse(rows[0]?.chosen_at ?? "") > Date.parse(row?.chosen_at ?? ""), `${row?.chosen_at} then ${rows[0]?.chosen_at}`);

    const months = async () => (await boss.client.rpc("admin_golden_record_months", { p_today: today })).data?.[0];
    const lastOfMonth = brisbaneDay(Date.UTC(year, month - 1, 0, 2));
    check(
      "admin_golden_record_months() adds up this month's and last month's days",
      same(await months(), { this_month: await daily(`${today.slice(0, 7)}-01`, today), last_month: await daily(`${day.slice(0, 7)}-01`, lastOfMonth) }) && (await months()).last_month >= 1,
      JSON.stringify(await months()),
    );

    const wrong = await takeBack(friend, sams);
    check("Taking back one that isn't your current choice does nothing", !wrong && (await choiceOf(friend, W)) === bosses, why(wrong));
    const back = await takeBack(friend, bosses);
    check("Taking back your current one leaves you with none that week", !back && Boolean(row) && (await storedFor(friend, W)).length === 0, why(back));
    const again = await give(friend, sams);
    const [fresh] = await storedFor(friend, W);
    check(
      "Giving one again after that counts as new",
      !again && Boolean(givenColumn) && Date.parse(fresh?.[givenColumn]) >= startedGiving - MINUTE && (await daily(day, day)) === wasThen,
      why(again),
    );
  }
  {
    const errors = await Promise.all([sams, bosses, sams, bosses, sams, bosses].map((pick) => give(friend, pick)));
    const rows = await storedFor(friend, W);
    check("Several at once, as from two devices, still leave exactly one", errors.every((error) => !error) && rows.length === 1 && [sams, bosses].includes(rows[0].pick_id), `${errors.filter(Boolean).map(why).join("; ")} ${rows.length} stored`);
  }

  // --- When the week is over --------------------------------------------------------------------------------
  {
    // Sam's pick from 7 days ago, all but 12 seconds.
    const closes = Math.ceil((serverNow() + 12_000) / 1000) * 1000;
    const ending = closes - WEEK;
    const samsEnding = await addPick(sam, ending);
    const matesEnding = await addPick(mate, ending);
    const error = await give(friend, samsEnding);
    check("It can be given until 7 days after the reveal", !error && (await choiceOf(friend, ending)) === samsEnding, why(error));
    const others = await give(sam, matesEnding);
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, closes + 1500 - serverNow())));
    const late = [await give(friend, samsEnding), await give(mate, samsEnding), await takeBack(friend, samsEnding), await takeBack(sam, matesEnding)];
    check(
      "...and is final from then: it can't be given, moved or taken back (55000)",
      !others && late.every((one) => one?.code === "55000") && (await choiceOf(friend, ending)) === samsEnding && (await choiceOf(mate, ending)) === "" && (await choiceOf(sam, ending)) === matesEnding,
      late.map(why).join("; "),
    );
    check("...but its total still shows", (await countsFor(friend.client, [samsEnding])).total(samsEnding) === 1);
    await admin.from("picks").delete().in("id", [samsEnding, matesEnding]);
  }

  // --- After unfriending ---------------------------------------------------------------------------------------
  // Boss gave one to the friend's pick, then they stop being friends.
  const { error: unfriended } = await boss.client.rpc("remove_friend", { p_friend_id: friend.id });
  {
    const totals = [(await countsFor(friend.client, [friends])).total(friends), (await countsFor(sam.client, [friends])).total(friends)];
    check(
      "Unfriending keeps a golden record already given: the total stays, and the owner still sees it",
      !unfriended && same(totals, [2, 2]) && (await giversSeen(friend.client, friends)).includes(boss.id),
      JSON.stringify(totals),
    );
    check(
      "...as does a friend of the owner's, who isn't connected to them either",
      !unfriended && same(await giversSeen(sam.client, friends), [sam.id, boss.id].sort()),
      JSON.stringify(await giversSeen(sam.client, friends)),
    );
    check("...though the owner can no longer read their profile", !unfriended && (await giversSeen(friend.client, friends)).includes(boss.id) && !(await canSeeProfile(friend.client, boss.id)));
    check("...and you always see your own", same(await giversSeen(boss.client, friends), [boss.id]), JSON.stringify(await giversSeen(boss.client, friends)));
  }

  // --- Claiming the notifications --------------------------------------------------------------------------------
  const CLAIM = "claim_golden_record_notifications";
  const RELEASE = "release_golden_record_notifications";
  {
    const answered = [];
    for (const [who, client] of [...everyoneElse, ["an admin", boss.client]]) {
      // A time so long ago that nothing could be claimed if it were let through.
      const claim = await client.rpc(CLAIM, { p_now: "2000-01-01T00:00:00Z" });
      const release = await client.rpc(RELEASE, { p_pick_ids: [], p_giver_ids: [] });
      if (!refused(claim.error) || !refused(release.error)) answered.push(`${who}: ${why(claim.error)}; ${why(release.error)}`);
    }
    check("Only the server's secret key can claim or release golden record notifications", answered.length === 0, answered.join(" | "));
  }
  if (IS_LIVE) {
    console.log("  (Claiming them is skipped on the live database: it would claim real ones.)");
  } else {
    // Someone else the friend can give theirs to, now that they can't see Boss's.
    const other = await createTestPerson("GoldOther", { logIn: false });
    const { error: unconnected } = await admin.from("friendships").insert([
      { user_id: other.id, friend_id: friend.id },
      { user_id: friend.id, friend_id: other.id },
    ]);
    if (unconnected) throw new Error(`Couldn't make the friend a friend: ${unconnected.message}`);
    const others = await addPick(other, W);
    await give(friend, others);
    const doneGiving = serverNow();
    // The friend's was moved there just now, but first given 13 hours ago.
    const given = givenColumn && (await storedFor(friend, W))[0]?.[givenColumn];
    const setGiven = async (time) => {
      if (!given) return;
      const { error } = await admin.from(TABLE).update({ [givenColumn]: time }).eq("user_id", friend.id).eq("reveal_at", iso(W));
      if (error) throw new Error(`Couldn't change when it was first given: ${error.message}`);
    };
    await setGiven(iso(startedGiving - 13 * HOUR));
    const release = (pairs) => admin.rpc(RELEASE, { p_pick_ids: pairs.map(([pick]) => pick), p_giver_ids: pairs.map(([, giver]) => giver) });
    const failed = [];
    // What's claimed at this time of this run's, as "pick giver". Anyone else's are released again.
    const claim = async (time) => {
      const { data, error } = await admin.rpc(CLAIM, { p_now: iso(time) });
      if (error) failed.push(why(error));
      const ours = (data ?? []).filter((row) => made.picks.includes(row.pick_id));
      const elsewhere = (data ?? []).filter((row) => !made.picks.includes(row.pick_id));
      if (elsewhere.length > 0) await release(elsewhere.map((row) => [row.pick_id, row.giver_id]));
      return ours;
    };
    const pairs = (rows) => rows.map((row) => `${row.pick_id} ${row.giver_id}`).sort();
    const pair = (pick, person) => `${pick} ${person.id}`;
    const none = async (time) => {
      const problems = failed.length;
      return pairs(await claim(time)).length === 0 && failed.length === problems;
    };

    const nothingYet = await none(startedGiving + 14 * MINUTE);
    check("Nothing is claimed before a choice has stood for 15 minutes", nothingYet, failed.at(-1));
    check("A choice more than 12 hours old is never announced", await none(doneGiving + 12 * HOUR + 5 * MINUTE), failed.at(-1));

    const due = await claim(doneGiving + 16 * MINUTE);
    await setGiven(given); // as it was, for the figures below
    check(
      "Both limits count from when it was moved there, not from when one was first given that week",
      Boolean(given) && nothingYet && pairs(due).includes(pair(others, friend)),
      failed.at(-1) ?? JSON.stringify(pairs(due)),
    );
    check(
      "After 15 minutes each current choice is claimed once: not where it was moved from, nor from someone no longer connected to the pick's owner",
      same(pairs(due), [pair(sams, mate), pair(others, friend), pair(friends, sam)].sort()),
      failed.at(-1) ?? JSON.stringify(pairs(due)),
    );
    const fromMate = due.find((row) => row.pick_id === sams);
    check(
      "...with the pick, its owner, the giver and the giver's name, and nothing else",
      same(fromMate, { pick_id: sams, owner_id: sam.id, giver_id: mate.id, giver_name: await actualName(mate.id) }),
      JSON.stringify(fromMate),
    );
    check("Once claimed, they're never claimed again", due.length > 0 && (await none(doneGiving + 17 * MINUTE)) && (await none(doneGiving + 11 * HOUR)));

    await release([[sams, friend.id], [friends, mate.id]]);
    check("Releasing works pair by pair: another giver's pair releases nothing", due.length > 0 && (await none(doneGiving + 17 * MINUTE)));
    await release([[sams, mate.id], [friends, sam.id]]);
    const atOnce = await Promise.all([claim(doneGiving + 17 * MINUTE), claim(doneGiving + 17 * MINUTE)]);
    check(
      "Released ones can be claimed again, and two checks at once claim each only once",
      same(pairs(atOnce.flat()), [pair(sams, mate), pair(friends, sam)].sort()),
      JSON.stringify(atOnce.map(pairs)),
    );

    // The friend moves theirs from that pick to Sam's, then back; and the
    // group-mate takes theirs back and gives it again.
    await give(friend, sams);
    await takeBack(mate, sams);
    await give(mate, sams);
    const moved = await claim(serverNow() + 16 * MINUTE);
    check("Moving it to another song tells that song's owner, and taking it back and giving it again tells nobody twice", same(pairs(moved), [pair(sams, friend)]), JSON.stringify(pairs(moved)));
    await give(friend, others);
    const back = await none(serverNow() + 16 * MINUTE);
    await give(friend, sams);
    check("However often someone moves it away and back, a song's owner hears from them once", moved.length === 1 && back && (await none(serverNow() + 16 * MINUTE)));
  }

  // --- The switch -------------------------------------------------------------------------------------------------
  {
    const setSwitch = (person, on) => person.client.rpc("set_notification_setting", { p_kind: "golden_record", p_on: on });
    const stored = async (person) => (await admin.from("notification_settings").select("*").eq("user_id", person.id).maybeSingle()).data;
    const { count, error: unreadable } = await admin.from("notification_settings").select("user_id", { count: "exact", head: true }).is("golden_record", null);
    const before = await stored(sam);
    check("Every settings row has a golden record switch, on unless it's been switched off", !unreadable && count === 0 && before?.golden_record === true, `${count} without; ${JSON.stringify(before)}`);
    const { error } = await setSwitch(sam, false);
    const after = await stored(sam);
    const own = await sam.client.from("notification_settings").select("golden_record").eq("user_id", sam.id);
    check(
      "People can switch golden record notifications off, leaving the others as they were, and see their own switch",
      !error && same({ ...after, golden_record: true, updated_at: null }, { ...before, updated_at: null }) && after?.golden_record === false && same(own.data, [{ golden_record: false }]),
      `${why(error)}; ${JSON.stringify(after)}`,
    );
    const others = [];
    for (const [who, client] of everyoneElse.filter(([, client]) => client !== sam.client)) {
      const { data } = await client.from("notification_settings").select("golden_record").eq("user_id", sam.id);
      if (data?.length) others.push(`${who} can see it`);
      await client.from("notification_settings").update({ golden_record: true }).eq("user_id", sam.id);
      if ((await stored(sam))?.golden_record !== false) others.push(`${who} can change it`);
    }
    check("Nobody else can see or change it: a stranger, a friend, a group-mate or a logged-out visitor", after?.golden_record === false && others.length === 0, others.join("; "));
    await setSwitch(sam, true);
    check("...and it can be switched on again", after?.golden_record === false && (await stored(sam))?.golden_record === true);
  }

  // --- The admin centre's figures -----------------------------------------------------------------------------------
  const WEEKS = "admin_golden_record_weeks";
  const weeksAsBoss = async (latest, weeks) => {
    const { data, error } = await boss.client.rpc(WEEKS, { p_latest: iso(latest), p_weeks: weeks });
    return error ? { error: why(error) } : data;
  };
  for (const [name, args] of [
    [WEEKS, { p_latest: iso(W), p_weeks: 1 }],
    ["admin_daily_golden_records", { p_from: today, p_to: today }],
    ["admin_golden_record_months", { p_today: today }],
  ]) {
    const answered = [];
    for (const [who, client] of everyoneElse) {
      const { error } = await client.rpc(name, args);
      if (error?.code !== "42501") answered.push(`${who}: ${why(error)}`);
    }
    const { error } = await boss.client.rpc(name, args);
    check(`${name}() is refused (42501) for everyone but admins`, answered.length === 0 && !error, [...answered, `an admin: ${why(error)}`].join("; "));
  }
  {
    const answers = [
      await boss.client.rpc(WEEKS, { p_latest: iso(serverNow() + HOUR), p_weeks: 1 }),
      await boss.client.rpc(WEEKS, { p_latest: iso(W), p_weeks: 0 }),
      await boss.client.rpc(WEEKS, { p_latest: iso(W), p_weeks: 27 }),
    ].map(({ error }) => error?.code ?? "answered");
    check(`${WEEKS}() refuses (22023) a reveal still to come, and anything but 1 to 26 weeks`, same(answers, ["22023", "22023", "22023"]), answers.join(", "));
    const many = await weeksAsBoss(W, 26);
    check(`...and gives a row for each of 26`, many.length === 26, JSON.stringify(many.error ?? many.length));
  }
  {
    const { data } = await admin.from(TABLE).select("user_id").eq("reveal_at", iso(W));
    const gave = new Set((data ?? []).map((row) => row.user_id)).size;
    const before = (await weeksAsBoss(W, 1))[0];
    check(
      "Each week says how many gave one, and everyone who gave one counts as able to (even accounts newer than the reveal)",
      gave === 4 && before?.gave === gave && before.eligible >= gave && Date.parse(before.reveal_at) === W && same(Object.keys(before).sort(), ["eligible", "gave", "reveal_at"]),
      `${gave} gave; ${JSON.stringify(before)}`,
    );

    // Someone who picked that week; a friend and a group-mate of theirs from
    // before it, who count; a friend from after it, and someone connected to
    // nobody who picked, who don't.
    const setUp = [];
    const note = ({ error }) => void (error && setUp.push(error.message));
    const person = async (label, joined) => {
      const one = await createTestPerson(label, { logIn: false });
      note(await admin.from("profiles").update({ created_at: iso(joined) }).eq("id", one.id));
      return one;
    };
    const befriend = async (one, other) => note(await admin.from("friendships").insert([{ user_id: one.id, friend_id: other.id }, { user_id: other.id, friend_id: one.id }]));
    const picker = await person("GoldPicker", W - DAY);
    const before1 = await person("GoldFriend", W - DAY);
    const before2 = await person("GoldMate", W);
    const after1 = await person("GoldLate", W + 1000);
    await person("GoldAlone", W - DAY);
    await befriend(before1, picker);
    await befriend(after1, picker);
    const { data: groupId } = await boss.client.rpc("create_group", { p_name: `${TEST_GROUP_PREFIX} ${runId} Gold` });
    note(await admin.from("group_members").insert([{ group_id: groupId, user_id: picker.id }, { group_id: groupId, user_id: before2.id }]));
    note(await boss.client.rpc("leave_group", { p_group_id: groupId })); // Boss picked that week too
    // The owner account (a friend of every new account, while its switch is on) may count too.
    const ready = (await weeksAsBoss(W, 1))[0];
    await addPick(picker, W);
    const after = (await weeksAsBoss(W, 1))[0];
    const ownerJoins = ready && after && ownerId ? [2, 3] : [2];
    check(
      "“Could give one” is the accounts that existed at the reveal and are connected to someone else whose pick was in it",
      setUp.length === 0 && ownerJoins.includes(after?.eligible - ready?.eligible) && after.gave === ready.gave,
      `${setUp.join("; ")} ${JSON.stringify({ ready, after })}`,
    );
  }
  {
    const { data: ours } = await admin.from(TABLE).select("user_id, pick_id").in("pick_id", made.picks);
    const since = await daily(...todayOn);
    check(
      "admin_daily_golden_records() counts each one on the day it was given",
      typeof since === "number" && typeof givenBefore === "number" && since - givenBefore === ours?.length && ours.length >= 4,
      `${givenBefore} before, ${since} after, ${ours?.length} of ours`,
    );
    const { data: empty, error: emptyError } = await boss.client.rpc("admin_daily_golden_records", { p_from: "2020-02-28", p_to: "2020-03-02" });
    check(
      "...and gives every day in order, with 0 for days without any",
      same(empty, ["2020-02-28", "2020-02-29", "2020-03-01", "2020-03-02"].map((day) => ({ day, golden_records: 0 }))),
      emptyError ? why(emptyError) : JSON.stringify(empty),
    );
    const { data: users } = await boss.client.rpc("admin_users");
    const figures = (person) => {
      const row = users?.find((one) => one.user_id === person.id);
      return [row?.golden_given, row?.golden_received];
    };
    const expected = (person, pick) => [ours?.filter((row) => row.user_id === person.id).length, ours?.filter((row) => row.pick_id === pick).length];
    check(
      "admin_users() gives how many golden records each person has given and received",
      ours?.length >= 4 && same([figures(sam), figures(friend), figures(stranger)], [expected(sam, sams), expected(friend, friends), [0, 0]]),
      JSON.stringify([figures(sam), figures(friend), figures(stranger)]),
    );
  }
}

// Radia Agents: the pull request history, the agent's read-only SQL, the
// monthly spending limit, the shared chats with their plans, and the weekly reports. Boss is the admin; the friend and group-mate are
// Boss's, and Sam and the stranger are neither.
//
// Pull requests are made up, numbered far above real ones and opened in 2020,
// and spending is set aside for real in this month, around whatever is
// already there. Chats and plans are made by test admins, and reports are for
// reveals of years ago. All are removed at the end.
async function radiaAgents(seeing, figures) {
  const made = { numbers: [], spending: [], chats: [], plans: [], reports: new Set() };
  try {
    await agentQueryChecks(seeing, figures);
    await agentPullRequestChecks(seeing, figures, made);
    await agentSpendingChecks(seeing, figures, made);
    await agentChatChecks(seeing, figures, made);
    await agentReportChecks(seeing, figures, made);
  } catch (error) {
    check("The Radia Agents checks ran to the end", false, error.message);
  } finally {
    await restoreSettings();
    if (made.numbers.length > 0) {
      const { error } = await admin.rpc("agent_save_sync", { p_pull_requests: [], p_remove: made.numbers });
      if (error) console.log(`Couldn't remove the test pull requests: ${error.message}`);
    }
    if (made.spending.length > 0) {
      const { error } = await admin.from("agent_spending").delete().in("id", made.spending);
      if (error) console.log(`Couldn't remove the test spending: ${error.message}`);
    }
    for (const [table, ids] of [["agent_plans", made.plans], ["agent_chats", made.chats]]) {
      for (let at = 0; at < ids.length; at += 50) {
        const { error } = await admin.from(table).delete().in("id", ids.slice(at, at + 50));
        if (error) console.log(`Couldn't remove the test rows in ${table}: ${error.message}`);
      }
    }
    if (made.reports.size > 0) await removeTestReports(made.reports);
  }
}

const brisbaneDateOf = (time) => new Date(time + 10 * 60 * 60 * 1000).toISOString().slice(0, 10);

// Removes the reports for these reveal dates, and their recommendations.
async function removeTestReports(dates) {
  const { data, error } = await admin.from("agent_reports").select("*");
  const isTheirs = (row) => Object.entries(row).some(([name, value]) => /reveal/.test(name) && dates.has(/T/.test(String(value)) ? brisbaneDateOf(Date.parse(value)) : value));
  const ids = (data ?? []).filter(isTheirs).map((row) => row.id);
  const { data: suggested } = await admin.rpc("agent_list_recommendations", { p_reveal_date: null });
  const theirs = (suggested ?? []).filter((row) => dates.has(row.reveal_date)).map((row) => row.id);
  const removing = [
    theirs.length > 0 && (await admin.from("agent_recommendations").delete().in("id", theirs)).error,
    ids.length > 0 && (await admin.from("agent_reports").delete().in("id", ids)).error,
  ];
  for (const problem of [error, ...removing]) if (problem) console.log(`Couldn't remove the test reports: ${problem.message}`);
}

const agentWhy = (error) => (error ? `${error.code}: ${error.message}` : "it worked");
// The one row of a function that gives one.
const agentRow = ({ data }) => (Array.isArray(data) ? data[0] : data) ?? null;

// Everyone but an admin: a stranger, a friend and a group-mate of one, any
// other logged-in person, and a logged-out visitor.
const agentOutsiders = ({ sam, friend, groupMate, stranger }) => [
  ["a stranger", stranger.client],
  ["an admin's friend", friend.client],
  ["an admin's group-mate", groupMate.client],
  ["a logged-in non-admin", sam.client],
  ["a logged-out visitor", loggedOut],
];

// Who, of these callers, isn't refused with 42501.
async function agentNotRefused(callers, name, args) {
  const answered = [];
  for (const [who, client] of callers) {
    const { error } = await client.rpc(name, args);
    if (error?.code !== "42501") answered.push(`${who}: ${agentWhy(error)}`);
  }
  return answered;
}

async function agentQueryChecks(seeing, { boss }) {
  console.log("\nRadia Agents: read-only SQL (agent_query)");
  const { sam } = seeing;
  const ask = async (client, sql) => {
    const answer = await client.rpc("agent_query", { p_sql: sql });
    return { error: answer.error, answered: answer.data !== null, rows: agentRow(answer)?.rows ?? null, truncated: agentRow(answer)?.truncated ?? null };
  };
  const COUNT = "select count(*)::integer as people from reporting.people";

  // --- Who may ask ------------------------------------------------------------
  for (const [who, client] of [["An admin", boss.client], ["The app's server", admin]]) {
    const { error, rows, truncated } = await ask(client, COUNT);
    check(
      `${who} can read the reporting views, and gets the rows as an array`,
      !error && Array.isArray(rows) && rows.length === 1 && rows[0].people >= 5 && truncated === false,
      error ? agentWhy(error) : JSON.stringify({ rows, truncated }),
    );
  }
  {
    const answered = await agentNotRefused(agentOutsiders(seeing), "agent_query", { p_sql: COUNT });
    check("Nobody else can, logged out included (42501)", answered.length === 0, answered.join("; "));
  }

  // --- What it can read ----------------------------------------------------------
  {
    const wrong = [];
    for (const view of ["people", "reveal_weeks", "activity_days", "engagement_days", "group_weeks", "mix_weeks", "suggestion_requests", "timing_days", "tracking"]) {
      const { error, rows } = await ask(boss.client, `select count(*)::integer as n from reporting.${view}`);
      if (error || !(rows?.[0]?.n >= 0)) wrong.push(`${view}: ${agentWhy(error)}`);
    }
    check("Every reporting view can be read", wrong.length === 0, wrong.join("; "));
  }
  {
    const { error, rows } = await ask(
      boss.client,
      `select people.sign_up_method, count(distinct people.person)::integer as people, count(weeks.picked_on)::integer as picks
         from reporting.people as people left join reporting.reveal_weeks as weeks on weeks.person = people.person
        group by people.sign_up_method having count(*) > 0 order by people.sign_up_method`,
    );
    const email = rows?.find((row) => row.sign_up_method === "email");
    check("Views can be joined, grouped and counted", !error && email?.people >= 5 && email.picks >= 1, error ? agentWhy(error) : JSON.stringify(rows));
  }
  {
    const { error, rows } = await ask(boss.client, "select person from reporting.people order by person desc limit 5");
    const people = rows?.map((row) => row.person) ?? [];
    check("Rows keep the order asked for", !error && people.length === 5 && isDeepStrictEqual(people, [...people].sort().reverse()), error ? agentWhy(error) : people.join(", "));
  }

  {
    const wrong = [];
    for (const sql of [
      "with p as (select person from reporting.people) select count(*)::integer as people from p",
      `${COUNT};`,
      "with p as (select person from reporting.people) select count(*)::integer as people from p;",
    ]) {
      const { error, rows } = await ask(boss.client, sql);
      if (error || rows?.length !== 1 || !(rows[0].people >= 5)) wrong.push(`${sql} → ${error ? agentWhy(error) : JSON.stringify(rows)}`);
    }
    check("A select can start with a with, or end in a semicolon", wrong.length === 0, wrong.join("; "));
  }

  // --- At most 200 rows --------------------------------------------------------------
  const MANY = "select one.person from reporting.people as one cross join reporting.people as two cross join reporting.people as three";
  for (const [what, sql, rowCount, more] of [
    ["A query with exactly 200 rows gives them all, and doesn't say there were more", `${MANY} limit 200`, 200, false],
    ["One with 201 gives 200, and says there were more", `${MANY} limit 201`, 200, true],
    ["...and so does one with no limit of its own", `${MANY} limit 5000`, 200, true],
  ]) {
    const { error, rows, truncated } = await ask(boss.client, sql);
    check(what, !error && rows?.length === rowCount && truncated === more, error ? agentWhy(error) : `${rows?.length} rows, truncated: ${truncated}`);
  }

  // --- Anything outside the reporting views ------------------------------------------------
  const refusedAs = async (codes, statements) => {
    const wrong = [];
    for (const sql of statements) {
      for (const client of [boss.client, admin]) {
        const { error, answered } = await ask(client, sql);
        if (answered || !codes.includes(error?.code)) wrong.push(`${sql} → ${agentWhy(error)}`);
      }
    }
    return wrong;
  };
  {
    const wrong = await refusedAs(["42501"], [
      "select display_name from public.profiles",
      "select email from auth.users",
      "select salt from private.reporting_salt",
      "select user_id, person from private.reporting_people",
      "select url, headers from net.http_request_queue",
      "select decrypted_secret from vault.decrypted_secrets",
      "select name from storage.objects",
      "select command from cron.job",
      "select rolname from pg_catalog.pg_authid",
      "select rolname from pg_roles",
      "select relname from pg_class",
      "select query from pg_stat_activity",
      "select table_name from information_schema.tables",
      "select track_name from public.picks",
      "select * from public.agent_spending",
      "select * from public.agent_chats",
      "select * from public.agent_messages",
      "select * from public.agent_plans",
      "select * from reporting.agent_chats",
      "select * from public.agent_reports",
      "select * from public.agent_recommendations",
      "select * from reporting.agent_reports",
      "select * from reporting.agent_recommendations",
    ]);
    check("No other schema can be read, system catalogues included, by an admin or the server (42501)", wrong.length === 0, wrong.join("; "));
  }

  // --- Anything that isn't one select -----------------------------------------------------------
  {
    const wrong = await refusedAs(["22023"], [
      null,
      "",
      "   ",
      "hello",
      `update public.profiles set display_name = 'hacked' where id = '${sam.id}'`,
      `delete from public.personal_codes where user_id = '${sam.id}'`,
      `insert into public.admins (user_id) values ('${sam.id}')`,
      "truncate public.hacked",
      "drop view if exists reporting.hacked",
      "create table public.hacked (id integer)",
      "alter role hacked with login",
      "grant select on public.profiles to hacked",
      "set role postgres",
      "reset all",
      "commit",
      "explain select 1",
      "do $$ begin null; end $$",
      "copy public.profiles to stdout",
      "select 1; select 2",
      `select 1; delete from public.personal_codes where user_id = '${sam.id}'`,
    ]);
    check("Anything that isn't a single select is refused, by an admin or the server (22023)", wrong.length === 0, wrong.join("; "));
  }

  // --- Ways round it ---------------------------------------------------------------------------------
  {
    const wrong = await refusedAs(["42501", "22023"], [
      // Comments, quotes and escapes.
      "select display_name from public/**/./**/profiles",
      "select display_name from public -- a note\n . profiles",
      'select display_name from "public"."profiles"',
      'select display_name from U&"\\0070ublic".U&"\\0070rofiles"',
      `select display_name from U&"!0070ublic"."profiles" uescape '!'`,
      "select '/*' as one, (select count(*) from public.profiles) as two, '*/' as three",
      "select e'\\'/*' as one, (select count(*) from public.profiles) as two, '*/' as three",
      "select $$'$$ as one, (select count(*) from public.profiles) as two, $$'$$ as three",
      // Without saying the schema.
      "select display_name from profiles",
      // Inside something allowed.
      "select (select count(*) from public.profiles) as n from reporting.people",
      "select person from reporting.people where exists (select 1 from auth.users)",
      "select person from reporting.people union all select display_name from public.profiles",
      "select hidden.display_name from reporting.people cross join lateral (select display_name from public.profiles) as hidden",
      "select * from (table public.profiles) as hidden",
      "with hidden as (select display_name from public.profiles) select * from hidden",
      "with people as (select * from reporting.people) select (select count(*) from public.picks) from people",
      `with gone as (delete from public.personal_codes where user_id = '${sam.id}' returning user_id) select * from gone`,
      "select * into public.hacked from reporting.people",
      `select 1) as hidden; delete from public.personal_codes where user_id = '${sam.id}'; --`,
      // Functions that run text as SQL, or read tables named in text.
      "select query_to_xml('select display_name from public.profiles', true, false, '')",
      "select query_to_xml('select display_name from ' || 'pub' || 'lic.profiles', true, false, '')",
      "select table_to_xml('public.profiles', true, false, '')",
      "select schema_to_xml('public', true, false, '')",
      "select * from pg_catalog.ts_stat('select to_tsvector(display_name) from public.profiles')",
      // Other functions: files, requests, settings, other sessions, and Radia's own.
      "select pg_read_file('/etc/passwd')",
      "select net.http_get('https://example.com')",
      "select net.http_post('https://example.com', '{}'::jsonb)",
      "select set_config('role', 'postgres', true)",
      "select pg_catalog.set_config('request.jwt.claims', '{}', false)",
      "select current_setting('request.jwt.claims', true)",
      "select pg_terminate_backend(1)",
      "select public.agent_sync_failed()",
      "select public.agent_query('select 1')",
      "select * from public.admin_users(null)",
    ]);
    check("Forbidden names stay refused in comments, quotes, escapes, subqueries, a with, and functions that run text or reach outside", wrong.length === 0, wrong.join("; "));
  }
  {
    const { data: code } = await admin.from("personal_codes").select("code").eq("user_id", sam.id).maybeSingle();
    const { data: admins } = await admin.from("admins").select("user_id").eq("user_id", sam.id);
    const stillWorks = await ask(boss.client, "select count(*)::integer as n from reporting.tracking");
    check(
      "...and none of it changed anything",
      (await actualName(sam.id)) === `Test Sam ${runId}` && code?.code === sam.code && admins?.length === 0 && !stillWorks.error,
      agentWhy(stillWorks.error),
    );
  }

  // --- At most 10 seconds ---------------------------------------------------------------------------------
  {
    // Every person with every other, twelve times over: it would never finish.
    const names = Array.from({ length: 12 }, (_, index) => `reporting.people as p${index}`);
    const endless = `select count(*) as n from ${names.join(", ")}`;
    const started = Date.now();
    const outcomes = await Promise.all([boss.client, admin].map((client) => ask(client, endless)));
    const seconds = (Date.now() - started) / 1000;
    const stopped = ({ error }) => error?.code === "57014" || /time|too long|cancel/i.test(error?.message ?? "");
    check(
      "A query still running after 10 seconds is stopped, for an admin and the server",
      outcomes.every(stopped) && seconds < 15,
      `${outcomes.map(({ error }) => agentWhy(error)).join("; ")}, after ${seconds.toFixed(1)}s`,
    );
  }
}

async function agentPullRequestChecks(seeing, { boss }, made) {
  console.log("\nRadia Agents: the pull request history");
  const base = 1_500_000_000 + parseInt(runId, 16) * 30;
  const word = `zq${runId}`;
  // Midday in Brisbane, so many days into 2020.
  const dayAt = (days) => new Date(Date.UTC(2020, 0, 1 + days, 2)).toISOString();
  const pull = (index, changes = {}) => {
    made.numbers.push(base + index);
    return {
      number: base + index,
      title: `${word} item ${index}`,
      description: `What item ${index} changed`,
      author: "test-author",
      labels: [],
      state: "merged",
      opened_at: dayAt(index),
      merged_at: new Date(Date.parse(dayAt(index)) + 60 * 60 * 1000).toISOString(),
      updated_at: new Date(Date.parse(dayAt(index)) + 60 * 60 * 1000).toISOString(),
      ...changes,
    };
  };
  const OPEN = { state: "open", merged_at: null };
  const save = (pulls, remove = []) => admin.rpc("agent_save_sync", { p_pull_requests: pulls, p_remove: remove });
  const search = async ({ words = null, state = null, from = null, to = null }, client = boss.client) => {
    const { data, error } = await client.rpc("agent_search_pull_requests", { p_words: words, p_state: state, p_from: from, p_to: to });
    return { error, rows: data ?? [], found: (data ?? []).map((row) => row.number - base) };
  };
  const read = async (index, client = boss.client) => {
    const answer = await client.rpc("agent_read_pull_request", { p_number: base + index });
    const row = agentRow(answer);
    return { error: answer.error, row: row?.number ? row : null };
  };
  const status = async () => agentRow(await boss.client.rpc("agent_sync_status"));
  const recent = (stamp) => Math.abs(Date.parse(stamp ?? "") - serverNow()) < 60_000;

  // --- Saving -------------------------------------------------------------------
  const before = await status();
  // 0 to 24: every fifth is open. Each is opened a day after the one before.
  const first = Array.from({ length: 25 }, (_, index) => pull(index, index % 5 === 0 ? OPEN : {}));
  {
    const { error } = await save(first);
    const after = await status();
    check("The app's server can save pull requests", !error, agentWhy(error));
    check(
      "The status counts them as merged or open, and says when they were synced",
      after?.merged - before?.merged === 20 && after?.open - before?.open === 5 && recent(after?.last_synced_at),
      JSON.stringify({ before, after }),
    );
    check("...and has nothing else in it", Object.keys(after ?? {}).sort().join() === "last_failed_at,last_synced_at,merged,open", JSON.stringify(after));
  }

  // --- Searching ------------------------------------------------------------------
  const down = (from, to) => Array.from({ length: from - to + 1 }, (_, index) => from - index);
  {
    const { error, rows, found } = await search({ words: word });
    check("A search gives the newest 20, newest first", !error && isDeepStrictEqual(found, down(24, 5)), error ? agentWhy(error) : found.join());
    check(
      "...each without its description",
      rows.length > 0 && rows.every((row) => Object.keys(row).sort().join() === "author,labels,merged_at,number,opened_at,state,title"),
      JSON.stringify(rows[0]),
    );
  }
  for (const [what, asked, expected] of [
    ["A search can be for open ones only", { words: word, state: "open" }, [20, 15, 10, 5, 0]],
    ["...or merged ones only", { words: word, state: "merged", to: "2020-01-05" }, [4, 3, 2, 1]],
    ["...or between two dates, both included", { words: word, from: "2020-01-10", to: "2020-01-12" }, [11, 10, 9]],
    ["...or from a date on", { words: word, from: "2020-01-23" }, [24, 23, 22]],
    ["...or for more than one word", { words: `${word} item 7` }, [7]],
    ["...and finds nothing, without an error, when nothing matches", { words: `${word}nothing` }, []],
  ]) {
    const { error, found } = await search(asked);
    check(what, !error && isDeepStrictEqual(found, expected), error ? agentWhy(error) : `${found.join()}; expected ${expected.join()}`);
  }
  {
    const { error, rows } = await search({});
    check("A search for anything at all gives at most 20", !error && rows.length === 20, error ? agentWhy(error) : `${rows.length} rows`);
  }
  {
    // The second of each pair would match if the mark were a wildcard.
    await save([
      pull(25, { title: `${word}p%cd first` }),
      pull(26, { title: `${word}pxxcd second` }),
      pull(27, { title: `${word}u_cd first` }),
      pull(28, { title: `${word}uxcd second` }),
      pull(29, { title: `${word}q Ben's "quiet" mode` }),
    ]);
    const wrong = [];
    for (const [words, expected] of [
      [`${word}p%cd`, [25]],
      [`${word}u_cd`, [27]],
      [`${word}q Ben's`, [29]],
      [`Ben's "quiet" mode`, [29]],
    ]) {
      const { error, found } = await search({ words, from: "2020-01-01", to: "2020-12-31" });
      if (error || !isDeepStrictEqual(found.filter((index) => index >= 0 && index < 30), expected)) wrong.push(`${words} → ${error ? agentWhy(error) : found.join()}`);
    }
    check("%, _ and quotes in the words are plain text", wrong.length === 0, wrong.join("; "));
  }

  // --- Reading one --------------------------------------------------------------------
  {
    const { error } = await save([pull(1, { title: `${word} renamed`, description: "A new description", labels: ["bug", "design"] })]);
    const { row } = await read(1);
    check(
      "Reading one gives all of it, as last saved",
      !error && row?.title === `${word} renamed` && row.description === "A new description" && row.author === "test-author" && row.state === "merged" &&
        isDeepStrictEqual(row.labels, ["bug", "design"]) && Date.parse(row.opened_at) === Date.parse(dayAt(1)) && Date.parse(row.merged_at) === Date.parse(dayAt(1)) + 60 * 60 * 1000,
      error ? agentWhy(error) : JSON.stringify(row),
    );
    check("...and nothing more", Object.keys(row ?? {}).sort().join() === "author,description,labels,merged_at,number,opened_at,state,title", JSON.stringify(row));
    const { found } = await search({ words: `${word} renamed` });
    check("Saving one again updates it, and never makes a second", isDeepStrictEqual(found, [1]), found.join());
  }
  {
    const { error } = await save([pull(2, { description: null })]);
    const { row } = await read(2);
    check("One can have no description", !error && Boolean(row) && !row.description, error ? agentWhy(error) : JSON.stringify(row));
  }
  {
    await save([pull(0)]);
    const { row } = await read(0);
    check("An open one that's been merged becomes merged", row?.state === "merged" && Boolean(row.merged_at), JSON.stringify(row));
  }
  {
    const { error } = await save([], [base + 5]);
    const gone = await read(5);
    const kept = await read(10);
    check("One closed without merging is removed, and the others stay", !error && !gone.error && gone.row === null && kept.row?.state === "open", agentWhy(error ?? gone.error));
  }
  {
    const same = [pull(3, { title: `${word}twice a` }), pull(4, { title: `${word}twice b` })];
    const results = await Promise.all([save(same), save([...same].reverse()), save(same)]);
    const { found } = await search({ words: `${word}twice` });
    check("Two syncs at once give the same as one", results.every(({ error }) => !error) && isDeepStrictEqual(found, [4, 3]), `${results.map(({ error }) => agentWhy(error)).join("; ")}; ${found.join()}`);
  }

  // --- A sync that failed -------------------------------------------------------------------
  {
    const was = await status();
    const { error } = await admin.rpc("agent_sync_failed");
    const now = await status();
    check(
      "A failed sync is recorded, and leaves the history and when it last worked as they were",
      !error && recent(now?.last_failed_at) && Boolean(was?.last_synced_at) && isDeepStrictEqual({ ...now, last_failed_at: null }, { ...was, last_failed_at: null }),
      error ? agentWhy(error) : JSON.stringify({ was, now }),
    );
  }

  // --- Who may ------------------------------------------------------------------------------------
  const outsiders = agentOutsiders(seeing);
  const everyone = [["an admin", boss.client], ...outsiders];
  {
    const found = await search({ words: `${word} renamed` }, admin);
    const one = await read(1, admin);
    check("The app's server can search and read them too", isDeepStrictEqual(found.found, [1]) && one.row?.title === `${word} renamed`, agentWhy(found.error ?? one.error));
  }
  for (const [name, args] of [
    ["agent_search_pull_requests", { p_words: word, p_state: null, p_from: null, p_to: null }],
    ["agent_read_pull_request", { p_number: base + 1 }],
    ["agent_sync_status", undefined],
  ]) {
    const answered = await agentNotRefused(outsiders, name, args);
    check(`${name}() is refused (42501) for everyone who isn't an admin, logged out included`, answered.length === 0, answered.join("; "));
  }
  for (const [name, args] of [
    ["agent_save_sync", { p_pull_requests: [pull(1, { title: "hacked" })], p_remove: [base + 2] }],
    ["agent_sync_failed", undefined],
  ]) {
    const answered = await agentNotRefused(everyone, name, args);
    check(`${name}() is refused (42501) for everyone but the server, admins included`, answered.length === 0, answered.join("; "));
  }
  {
    const wrong = [];
    for (const [who, client] of everyone) {
      const { data, error } = await client.from("agent_pull_requests").select("*").limit(1);
      if (error ? error.code !== "42501" : data.length > 0) wrong.push(`${who} reads: ${agentWhy(error)}`);
      await client.from("agent_pull_requests").update({ title: "hacked" }).eq("number", base + 1);
      await client.from("agent_pull_requests").delete().eq("number", base + 1);
      if ((await read(1)).row?.title !== `${word} renamed`) wrong.push(`${who} changed it`);
    }
    check("Nobody reads or changes the table directly, admins included", wrong.length === 0 && Boolean((await read(2)).row), wrong.join("; "));
  }
}

async function agentSpendingChecks(seeing, { boss }, made) {
  console.log("\nRadia Agents: the spending limit");
  const { AGENT_MONTHLY_LIMIT_USD, AGENT_REPORT_RESERVE_USD } = await import(pathToFileURL(`${projectDir}src/config.ts`).href);
  // In millionths of a dollar, from the app's settings: the database must use the same.
  const LIMIT = AGENT_MONTHLY_LIMIT_USD * 1_000_000;
  const CHAT_LIMIT = LIMIT - AGENT_REPORT_RESERVE_USD * 1_000_000;
  const MODELS = { chat: "claude-sonnet-5-6", report: "claude-opus-5-6" };

  // Gives the call's ID, null when it's refused, or the error.
  const setAside = async (purpose, amount) => {
    const { data, error } = await admin.rpc("agent_set_aside", { p_purpose: purpose, p_model: MODELS[purpose] ?? MODELS.chat, p_max_microdollars: amount });
    if (typeof data === "string") made.spending.push(data);
    return error ? agentWhy(error) : data;
  };
  const isId = (value) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(value ?? "");
  const settle = async (id, amount) => (await admin.rpc("agent_settle", { p_id: id, p_microdollars: amount })).error;
  const month = async () => {
    const row = agentRow(await boss.client.rpc("agent_month_spending"));
    const [chat, report] = [Number(row?.chat_microdollars ?? NaN), Number(row?.report_microdollars ?? NaN)];
    return { row, chat, report, total: chat + report };
  };

  // --- Setting aside and settling ---------------------------------------------------
  const start = await month();
  check("An admin sees this month's spending, for chat and reports, and nothing else", Object.keys(start.row ?? {}).sort().join() === "chat_microdollars,report_microdollars" && start.total >= 0, JSON.stringify(start.row));
  const call = await setAside("chat", 900_000);
  {
    const now = await month();
    check("A call's greatest possible cost counts from before it's made", isId(call) && now.chat - start.chat === 900_000 && now.report === start.report, `${call}; ${JSON.stringify(now.row)}`);
  }
  {
    const error = await settle(call, 250_001);
    const now = await month();
    check("...and is replaced by the real cost afterwards", !error && now.chat - start.chat === 250_001 && now.report === start.report, error ? agentWhy(error) : JSON.stringify(now.row));
  }
  {
    const report = await setAside("report", 400_000);
    const now = await month();
    check("A report's counts as a report's", isId(report) && now.report - start.report === 400_000 && now.chat - start.chat === 250_001, `${report}; ${JSON.stringify(now.row)}`);
  }
  {
    const other = await setAside("other", 1);
    check("Only chats and reports can spend", !isId(other) && !String(other).startsWith("PGRST"), String(other));
  }

  // --- Chat's share ----------------------------------------------------------------------
  let now = await month();
  {
    // Two calls that each fit, but not together.
    const half = Math.floor((CHAT_LIMIT - now.chat) / 2) + 1;
    const results = await Promise.all(Array.from({ length: 6 }, () => setAside("chat", half)));
    check("Of several chats at the same moment, only one takes the last of chat's share", results.filter(isId).length === 1 && results.filter((one) => one === null).length === 5, results.join(", "));
  }
  now = await month();
  check("A chat that would take chat past its share is refused", (await setAside("chat", CHAT_LIMIT - now.chat + 1)) === null);
  const lastChat = await setAside("chat", CHAT_LIMIT - now.chat);
  check("...one that reaches it exactly isn't", isId(lastChat), String(lastChat));
  check("...and then the next is refused, however small", (await setAside("chat", 1)) === null);

  // --- The month's limit ---------------------------------------------------------------------
  now = await month();
  {
    const half = Math.floor((LIMIT - now.total) / 2) + 1;
    const results = await Promise.all(Array.from({ length: 6 }, () => setAside("report", half)));
    check("The rest is still there for reports, and of several at the same moment only one takes the last of it", results.filter(isId).length === 1 && results.filter((one) => one === null).length === 5, results.join(", "));
  }
  now = await month();
  check("A report that would take the month past the limit is refused", (await setAside("report", LIMIT - now.total + 1)) === null);
  const lastReport = await setAside("report", LIMIT - now.total);
  check("...one that reaches it exactly isn't", isId(lastReport) && (await month()).total === LIMIT, String(lastReport));
  check("...and then the next is refused, a report's or a chat's", (await setAside("report", 1)) === null && (await setAside("chat", 1)) === null);

  // --- Reports can use what chat hasn't -----------------------------------------------------------
  {
    for (const id of made.spending) await settle(id, 0);
    now = await month();
    const large = await setAside("report", LIMIT - now.total);
    check("Reports can use all that's left, more than the part kept for them", isId(large) && LIMIT - now.total > LIMIT - CHAT_LIMIT, String(large));
    check("...and then a chat is refused, though chat is under its own share", (await setAside("chat", 1)) === null && (await month()).chat < CHAT_LIMIT);

    // --- The month, in Brisbane (always UTC+10) ------------------------------------------------------
    const HOUR = 60 * 60 * 1000;
    const today = new Date(serverNow() + 10 * HOUR);
    const startOf = (months) => Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + months, 1) - 10 * HOUR;
    // When it was set aside: whichever of its times say just now.
    const { data: stored } = await admin.from("agent_spending").select("*").eq("id", large).maybeSingle();
    const times = Object.keys(stored ?? {}).filter((name) => /^\d{4}-\d\d-\d\dT/.test(String(stored[name])) && Math.abs(Date.parse(stored[name]) - serverNow()) < 5 * 60 * 1000);
    const countsAt = async (time) => {
      const { error } = await admin.from("agent_spending").update(Object.fromEntries(times.map((name) => [name, new Date(time).toISOString()]))).eq("id", large);
      const { report } = await month();
      return error ? agentWhy(error) : report > now.report;
    };
    check("(The spending says when it was set aside)", times.length > 0, JSON.stringify(stored));
    if (times.length > 0) {
      check("Spending at 23:59 on the last day of last month, Brisbane time, isn't this month's", (await countsAt(startOf(0) - 60_000)) === false);
      check("...so it doesn't use up this month's limit", isId(await setAside("chat", 1)));
      check("Spending at 00:00 on the 1st, Brisbane time, is", (await countsAt(startOf(0))) === true);
      check("...and so is 23:59 on this month's last day", (await countsAt(startOf(1) - 60_000)) === true);
      check("...but not 00:00 on the 1st of next month", (await countsAt(startOf(1))) === false);
    }
  }

  // --- Who may -----------------------------------------------------------------------------------------
  const outsiders = agentOutsiders(seeing);
  const everyone = [["an admin", boss.client], ...outsiders];
  const kept = await setAside("chat", 1234);
  const was = await month();
  {
    const answered = await agentNotRefused(outsiders, "agent_month_spending", undefined);
    check("agent_month_spending() is refused (42501) for everyone who isn't an admin, logged out included", answered.length === 0, answered.join("; "));
  }
  for (const [name, args] of [
    ["agent_set_aside", { p_purpose: "chat", p_model: MODELS.chat, p_max_microdollars: 1 }],
    ["agent_settle", { p_id: isId(kept) ? kept : randomUUID(), p_microdollars: 0 }],
  ]) {
    const answered = await agentNotRefused(everyone, name, args);
    check(`${name}() is refused (42501) for everyone but the server, admins included`, answered.length === 0, answered.join("; "));
  }
  {
    const wrong = [];
    for (const [who, client] of everyone) {
      const { data, error } = await client.from("agent_spending").select("*").limit(1);
      if (error ? error.code !== "42501" : data.length > 0) wrong.push(`${who} reads: ${agentWhy(error)}`);
      if (isId(kept)) await client.from("agent_spending").delete().eq("id", kept);
    }
    const after = await month();
    check("Nobody reads or changes the table directly, admins included", isId(kept) && wrong.length === 0 && isDeepStrictEqual(after.row, was.row), wrong.join("; ") || JSON.stringify({ was: was.row, after: after.row }));
  }
}

// Radia Agents, run 2: the admins' shared chats, and the plans saved from them.
// Boss and Deputy are admins. Leaver is one too, and deletes their account.
async function agentChatChecks(seeing, { boss }, made) {
  console.log("\nRadia Agents: chats and plans");
  const MINUTE = 60_000;
  const words = (text) => [{ type: "text", text }];
  const isId = (value) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(value ?? "");
  const nameOf = (label) => `Test ${label} ${runId}`;

  const deputy = await createTestPerson("Deputy");
  const leaver = await createTestPerson("Leaver", { logIn: false });
  {
    const { error } = await admin.from("admins").insert([{ user_id: deputy.id }, { user_id: leaver.id }]);
    check("(Deputy and Leaver are admins too)", !error, error?.message);
  }

  const start = async (chatId, askedBy, text, title = `DB test ${runId}`) => {
    const answer = await admin.rpc("agent_start_answer", { p_chat_id: chatId, p_asked_by: askedBy, p_title: title, p_content: text === null ? null : words(text) });
    const row = agentRow(answer);
    if (!chatId && isId(row?.chat_id)) made.chats.push(row.chat_id);
    return { error: answer.error, chat: row?.chat_id ?? null, answer: row?.answer_id ?? null };
  };
  const add = async (chat, answer, messages) => (await admin.rpc("agent_add_messages", { p_chat_id: chat, p_answer_id: answer, p_messages: messages })).error;
  const finish = async (chat, answer) => (await admin.rpc("agent_finish_answer", { p_chat_id: chat, p_answer_id: answer })).error;
  const read = async (chat, client = boss.client) => {
    const { data, error } = await client.rpc("agent_read_chat", { p_chat_id: chat });
    return { error, rows: data ?? [] };
  };
  const texts = async (chat) => (await read(chat)).rows.map((row) => row.content?.[0]?.text);
  const list = async (client = boss.client) => {
    const { data, error } = await client.rpc("agent_list_chats");
    return { error, rows: data ?? [] };
  };
  const listed = async (chat, client) => (await list(client)).rows.find((row) => row.id === chat) ?? null;
  const plans = async (client = boss.client) => {
    const { data, error } = await client.rpc("agent_list_plans");
    return { error, rows: data ?? [] };
  };
  const planOf = async (id) => (await plans()).rows.find((row) => row.id === id) ?? null;
  const savePlan = async (chat, askedBy, { id = null, title = "A plan", plan = "Do it." } = {}) => {
    const { data, error } = await admin.rpc("agent_save_plan", { p_chat_id: chat, p_asked_by: askedBy, p_plan_id: id, p_title: title, p_plan: plan });
    if (isId(data)) made.plans.push(data);
    return { error, id: data };
  };
  const recent = (stamp) => Math.abs(Date.parse(stamp ?? "") - serverNow()) < MINUTE;

  // Makes a chat as it would be this much later: every time kept with it and
  // its messages moves back by that much.
  const moveBack = async (chat, by) => {
    const wrong = [];
    const isTime = (value) => /^\d{4}-\d\d-\d\dT/.test(String(value));
    for (const [table, key] of [["agent_chats", "id"], ["agent_messages", "chat_id"]]) {
      const { data, error } = await admin.from(table).select("*").eq(key, chat);
      if (error) wrong.push(`${table}: ${agentWhy(error)}`);
      for (const row of data ?? []) {
        const moved = Object.fromEntries(Object.entries(row).filter(([, value]) => isTime(value)).map(([name, value]) => [name, new Date(Date.parse(value) - by).toISOString()]));
        if (Object.keys(moved).length === 0) continue;
        const same = Object.entries(row).filter(([, value]) => ["string", "number"].includes(typeof value) && !isTime(value));
        let change = admin.from(table).update(moved);
        for (const [name, value] of same) change = change.eq(name, value);
        const { error: changing } = await change;
        if (changing) wrong.push(`${table}: ${agentWhy(changing)}`);
      }
    }
    if (wrong.length > 0) check("(A chat can be made older)", false, wrong.join("; "));
  };

  // --- Asking and answering ------------------------------------------------------------
  const first = await start(null, boss.id, "How many accounts are there?", "How many accounts are there?");
  check("The app's server can start a chat with an admin's question", !first.error && isId(first.chat) && isId(first.answer), agentWhy(first.error));
  {
    const row = await listed(first.chat);
    check(
      "The list has it, with its title, who started it and that it's being answered",
      row?.title === "How many accounts are there?" && row.started_by === boss.id && row.started_by_name === nameOf("Boss") && row.answering === true && recent(row.last_message_at),
      JSON.stringify(row),
    );
    check("...and nothing else", Object.keys(row ?? {}).sort().join() === "answering,id,last_message_at,started_by,started_by_name,title", Object.keys(row ?? {}).join());
  }
  const LOOK_UP = [{ type: "tool_use", id: "toolu_1", name: "query_analytics", input: { sql: "select 1 as one" } }];
  const RESULT = [{ type: "tool_result", tool_use_id: "toolu_1", content: "one\n1" }];
  {
    const steps = [
      await add(first.chat, first.answer, [{ role: "assistant", content: LOOK_UP, microdollars: 1200 }, { role: "user", content: RESULT, microdollars: null }]),
      await add(first.chat, first.answer, [{ role: "assistant", content: words("There are 12."), microdollars: 3400 }]),
    ];
    const { error, rows } = await read(first.chat);
    check("Each finished step is added in order, with what it cost", steps.every((step) => !step) && !error && isDeepStrictEqual(
      rows.map(({ role, content, microdollars }) => [role, content, Number(microdollars ?? 0)]),
      [["user", words("How many accounts are there?"), 0], ["assistant", LOOK_UP, 1200], ["user", RESULT, 0], ["assistant", words("There are 12."), 3400]],
    ), steps.concat(error).filter(Boolean).map(agentWhy).join("; ") || JSON.stringify(rows));
    check("...numbered in order, each with when it was", rows.length === 4 && rows.every((row, index) => (index === 0 || row.position > rows[index - 1].position) && recent(row.created_at)), JSON.stringify(rows));
    check("Only the question says who asked it", rows[0]?.asked_by_name === nameOf("Boss") && rows.slice(1).every((row) => row.asked_by_name === null), JSON.stringify(rows.map((row) => row.asked_by_name)));
  }
  {
    const before = (await read(first.chat)).rows.length;
    const error = await add(first.chat, first.answer, [{ role: "assistant", content: words("Kept?"), microdollars: 1 }, { role: "robot", content: null, microdollars: 1 }]);
    const after = (await read(first.chat)).rows.length;
    check("Messages are added all or none", Boolean(error) && !String(error.code).startsWith("PGRST") && before === 4 && after === 4, `${agentWhy(error)}; ${before} then ${after}`);
  }

  // --- One answer at a time -----------------------------------------------------------------
  {
    const busy = await start(first.chat, deputy.id, "And groups?");
    check("A question while it's being answered is refused (55006), and isn't saved", busy.error?.code === "55006" && (await texts(first.chat)).length === 4, agentWhy(busy.error));
    const carrying = await start(first.chat, deputy.id, null);
    check("...and so is carrying on", carrying.error?.code === "55006", agentWhy(carrying.error));
  }
  {
    const error = await finish(first.chat, first.answer);
    check("Once it's finished, the chat isn't being answered", !error && (await listed(first.chat))?.answering === false, agentWhy(error));
    const late = await add(first.chat, first.answer, [{ role: "assistant", content: words("Late"), microdollars: 1 }]);
    check("...and that answer can't add any more (55000)", late?.code === "55000" && (await texts(first.chat)).length === 4, agentWhy(late));
  }
  {
    const both = await Promise.all([start(first.chat, boss.id, "One?"), start(first.chat, deputy.id, "Two?"), start(first.chat, deputy.id, "Three?")]);
    const through = both.filter(({ error }) => !error);
    check("Of several questions at the same moment, one goes through", through.length === 1 && both.filter(({ error }) => error?.code === "55006").length === 2 && (await texts(first.chat)).length === 5, both.map(({ error }) => agentWhy(error)).join("; "));
    await finish(first.chat, through[0]?.answer ?? null);
  }
  {
    const second = await start(first.chat, deputy.id, "And groups?", "Another title");
    const { rows } = await read(first.chat);
    const row = await listed(first.chat);
    check("Another admin can reply, as themselves, and the chat keeps its title and who started it", !second.error && second.chat === first.chat && rows.at(-1)?.asked_by_name === nameOf("Deputy") && row?.title === "How many accounts are there?" && row.started_by === boss.id, second.error ? agentWhy(second.error) : JSON.stringify({ last: rows.at(-1), row }));

    // It stops without finishing.
    await moveBack(first.chat, 4 * MINUTE);
    const soon = await start(first.chat, boss.id, "Hello?");
    check("An answer still counts as under way after 4 minutes", soon.error?.code === "55006", agentWhy(soon.error));
    await moveBack(first.chat, 2 * MINUTE + 10_000);
    check("One that stopped without finishing no longer counts after 6 minutes", (await listed(first.chat))?.answering === false);
    const before = (await texts(first.chat)).length;
    const again = await start(first.chat, boss.id, null);
    check("...so the chat can carry on, without a new question", !again.error && isId(again.answer) && again.answer !== second.answer && before > 0 && (await texts(first.chat)).length === before, agentWhy(again.error));
    const late = await add(first.chat, second.answer, [{ role: "assistant", content: words("Late"), microdollars: 1 }]);
    await finish(first.chat, second.answer);
    check("...and the one that stopped can neither add to it (55000) nor end the new one", late?.code === "55000" && (await listed(first.chat))?.answering === true, agentWhy(late));
    await finish(first.chat, again.answer);
  }
  {
    const unknown = await start(randomUUID(), boss.id, "Hello?");
    check("A question in a chat that doesn't exist is refused (P0002)", unknown.error?.code === "P0002", agentWhy(unknown.error));
    const { error, rows } = await read(randomUUID());
    check("...and reading it gives nothing", !error && rows.length === 0, agentWhy(error));
    const wrong = [];
    for (const [who, person] of [["a stranger", seeing.stranger], ["an admin's friend", seeing.friend], ["an admin's group-mate", seeing.groupMate], ["nobody", { id: null }]]) {
      for (const chat of [null, first.chat]) {
        const asked = await start(chat, person.id, "Hello?");
        if (asked.error?.code !== "42501") wrong.push(`${who}: ${agentWhy(asked.error)}`);
      }
    }
    check("The server can't ask for someone who isn't an admin (42501)", wrong.length === 0, wrong.join("; "));
  }

  // --- Plans ------------------------------------------------------------------------------------
  const other = await start(null, deputy.id, "Plan something");
  await finish(other.chat, other.answer);
  const plan = await savePlan(first.chat, deputy.id, { title: "A tape deck", plan: "Add a tape deck." });
  {
    const row = await planOf(plan.id);
    check("A plan is saved with its chat and who asked for it", !plan.error && row?.title === "A tape deck" && row.plan === "Add a tape deck." && row.chat_id === first.chat && row.asked_by === deputy.id && row.asked_by_name === nameOf("Deputy") && recent(row.updated_at), plan.error ? agentWhy(plan.error) : JSON.stringify(row));
    check("...and the list has nothing else about it", Object.keys(row ?? {}).sort().join() === "asked_by,asked_by_name,chat_id,id,plan,title,updated_at", Object.keys(row ?? {}).join());
  }
  {
    const newer = await savePlan(other.chat, boss.id, { title: "Another" });
    const order = async () => (await plans()).rows.map((row) => row.id).filter((id) => [plan.id, newer.id].includes(id));
    const before = await order();
    const again = await savePlan(first.chat, deputy.id, { id: plan.id, title: "Two tape decks", plan: "Add two." });
    const row = await planOf(plan.id);
    check("Given its ID, it's replaced, not added", !again.error && again.id === plan.id && row?.title === "Two tape decks" && row.plan === "Add two.", again.error ? agentWhy(again.error) : JSON.stringify(row));
    check("Plans are listed by their latest change, newest first", isDeepStrictEqual(before, [newer.id, plan.id]) && isDeepStrictEqual(await order(), [plan.id, newer.id]), before.join());
    const elsewhere = await savePlan(other.chat, deputy.id, { id: plan.id, title: "Taken" });
    const unknown = await savePlan(first.chat, deputy.id, { id: randomUUID(), title: "Taken" });
    check("A plan from another chat, or that doesn't exist, can't be replaced (P0002)", elsewhere.error?.code === "P0002" && unknown.error?.code === "P0002" && (await planOf(plan.id))?.title === "Two tape decks", `${agentWhy(elsewhere.error)}; ${agentWhy(unknown.error)}`);
  }

  // --- Who may ---------------------------------------------------------------------------------------
  const outsiders = agentOutsiders(seeing);
  const everyone = [["an admin", boss.client], ["another admin", deputy.client], ...outsiders];
  for (const [who, client] of [["Another admin", deputy.client], ["The app's server", admin]]) {
    const row = await listed(first.chat, client);
    const messages = await read(first.chat, client);
    const saved = (await plans(client)).rows.find((one) => one.id === plan.id);
    check(`${who} can list and read every chat and plan`, Boolean(row) && messages.rows.length > 4 && Boolean(saved), agentWhy(messages.error));
  }
  for (const [name, args] of [
    ["agent_list_chats", undefined],
    ["agent_read_chat", { p_chat_id: first.chat ?? randomUUID() }],
    ["agent_list_plans", undefined],
    ["agent_delete_chat", { p_chat_id: first.chat ?? randomUUID() }],
    ["agent_delete_plan", { p_plan_id: plan.id ?? randomUUID() }],
  ]) {
    const answered = await agentNotRefused(outsiders, name, args);
    check(`${name}() is refused (42501) for everyone who isn't an admin, logged out included`, answered.length === 0, answered.join("; "));
  }
  for (const [name, args] of [
    ["agent_start_answer", { p_chat_id: null, p_asked_by: boss.id, p_title: "hacked", p_content: words("hacked") }],
    ["agent_add_messages", { p_chat_id: first.chat ?? randomUUID(), p_answer_id: first.answer ?? randomUUID(), p_messages: [] }],
    ["agent_finish_answer", { p_chat_id: first.chat ?? randomUUID(), p_answer_id: first.answer ?? randomUUID() }],
    ["agent_save_plan", { p_chat_id: first.chat ?? randomUUID(), p_asked_by: boss.id, p_plan_id: null, p_title: "hacked", p_plan: "hacked" }],
    ["agent_purge_chats", undefined],
  ]) {
    const answered = await agentNotRefused(everyone, name, args);
    check(`${name}() is refused (42501) for everyone but the server, admins included`, answered.length === 0, answered.join("; "));
  }
  {
    const wrong = [];
    const before = { chat: await listed(first.chat), messages: (await read(first.chat)).rows, plan: await planOf(plan.id) };
    for (const [who, client] of everyone) {
      for (const [table, key, id, change] of [
        ["agent_chats", "id", first.chat, { title: "hacked" }],
        ["agent_messages", "chat_id", first.chat, { content: words("hacked") }],
        ["agent_plans", "id", plan.id, { title: "hacked" }],
      ]) {
        const { data, error } = await client.from(table).select("*").limit(1);
        if (error ? error.code !== "42501" : data.length >= 0) wrong.push(`${who} reads ${table}: ${agentWhy(error)}`);
        const tried = [
          await client.from(table).update(change).eq(key, id ?? randomUUID()),
          await client.from(table).delete().eq(key, id ?? randomUUID()),
          await client.from(table).insert(change),
        ];
        if (tried.some((one) => one.error?.code !== "42501")) wrong.push(`${who} writes ${table}: ${tried.map((one) => agentWhy(one.error)).join(", ")}`);
      }
    }
    const after = { chat: await listed(first.chat), messages: (await read(first.chat)).rows, plan: await planOf(plan.id) };
    check("Nobody reads or changes the tables directly, admins included (42501)", wrong.length === 0 && Boolean(before.chat && before.plan) && isDeepStrictEqual(after, before), wrong.slice(0, 6).join("; "));
  }

  // --- Deleting ------------------------------------------------------------------------------------------
  {
    const refused = [
      await deputy.client.rpc("agent_delete_chat", { p_chat_id: first.chat }),
      await boss.client.rpc("agent_delete_plan", { p_plan_id: plan.id }),
      await boss.client.rpc("agent_delete_chat", { p_chat_id: randomUUID() }),
      await boss.client.rpc("agent_delete_plan", { p_plan_id: randomUUID() }),
    ];
    check(
      "An admin can't delete a chat another started, though they replied in it, nor a plan another asked for, though it's from their chat (42501)",
      refused.every(({ error }) => error?.code === "42501") && Boolean(await listed(first.chat)) && Boolean(await planOf(plan.id)),
      refused.map(({ error }) => agentWhy(error)).join("; "),
    );
  }
  {
    // While it's being answered.
    const going = await start(first.chat, deputy.id, "One more?");
    const { error } = await boss.client.rpc("agent_delete_chat", { p_chat_id: first.chat });
    const gone = await read(first.chat);
    check("Whoever started a chat can delete it, with its messages", !going.error && !error && (await listed(first.chat)) === null && !gone.error && gone.rows.length === 0, agentWhy(going.error ?? error));
    const late = await add(first.chat, going.answer, [{ role: "assistant", content: words("Late"), microdollars: 1 }]);
    check("...and an answer under way can't add to it (55000)", late?.code === "55000", agentWhy(late));
    const row = await planOf(plan.id);
    check("...but its plan stays, without a chat", row?.title === "Two tape decks" && row.chat_id === null, JSON.stringify(row));
  }
  {
    const { error } = await deputy.client.rpc("agent_delete_plan", { p_plan_id: plan.id });
    const { rows } = await plans();
    check("Whoever asked for a plan can delete it", !error && rows.length > 0 && !rows.some((row) => row.id === plan.id), agentWhy(error));
  }

  // --- 90 days ---------------------------------------------------------------------------------------------
  {
    const old = await start(null, boss.id, "Old");
    await finish(old.chat, old.answer);
    const kept = await start(null, boss.id, "Nearly old");
    await finish(kept.chat, kept.answer);
    const revived = await start(null, boss.id, "Old, but talked about since");
    await finish(revived.chat, revived.answer);
    const oldPlan = await savePlan(old.chat, boss.id, { title: "From an old chat" });
    await moveBack(old.chat, 90 * DAY + MINUTE);
    await moveBack(kept.chat, 90 * DAY - 5 * MINUTE);
    await moveBack(revived.chat, 200 * DAY);
    const again = await start(revived.chat, deputy.id, "Still useful?");
    await finish(revived.chat, again.answer);
    const { error } = await admin.rpc("agent_purge_chats");
    const left = [await listed(old.chat), (await read(old.chat)).rows[0], await listed(kept.chat), await listed(revived.chat)].map(Boolean);
    check("The clean-up deletes a chat with no message for 90 days, and no other", !error && isDeepStrictEqual(left, [false, false, true, true]) && (await texts(revived.chat)).length === 2, error ? agentWhy(error) : left.join());
    const row = await planOf(oldPlan.id);
    check("...and keeps its plan", row?.title === "From an old chat" && row.chat_id === null, JSON.stringify(row));
  }

  // --- An account that goes -----------------------------------------------------------------------------------
  {
    const theirs = await start(null, leaver.id, "Who am I?");
    await finish(theirs.chat, theirs.answer);
    const theirPlan = await savePlan(theirs.chat, leaver.id, { title: "Leaver's plan" });
    const before = (await listed(theirs.chat))?.started_by_name;
    await deletePerson(leaver);
    const row = await listed(theirs.chat);
    const { rows } = await read(theirs.chat);
    const saved = await planOf(theirPlan.id);
    check(
      "When an admin's account goes, their chats, questions and plans stay, and name no one",
      before === nameOf("Leaver") && row?.started_by === null && row.started_by_name === null && rows.length === 1 && rows[0].content?.[0]?.text === "Who am I?" && rows[0].asked_by_name === null && saved?.asked_by === null && saved.asked_by_name === null,
      JSON.stringify({ before, row, rows, saved }),
    );
    const { error } = await boss.client.rpc("agent_delete_chat", { p_chat_id: theirs.chat });
    check("...and nobody else can delete them (42501)", error?.code === "42501", agentWhy(error));
  }

  // --- The latest 100 -------------------------------------------------------------------------------------------
  {
    const batch = [];
    for (let round = 0; round < 6; round += 1) batch.push(...(await Promise.all(Array.from({ length: 17 }, (_, index) => start(null, boss.id, `Many ${round * 17 + index}`)))));
    const newest = await start(other.chat, boss.id, "The newest");
    const { error, rows } = await list();
    const times = rows.map((row) => Date.parse(row.last_message_at));
    check(
      "The list has the latest 100 chats, newest activity first",
      batch.every((one) => !one.error) && !newest.error && !error && rows.length === 100 && rows[0].id === other.chat && times.every((time, index) => index === 0 || time <= times[index - 1]),
      `${rows.length} chats; ${agentWhy(batch.find((one) => one.error)?.error ?? newest.error ?? error)}`,
    );
  }
  await admin.from("admins").delete().eq("user_id", deputy.id);
}

// Radia Agents, run 3: the weekly reports and their recommendations, and the
// figures functions the app's server may call to write one. Boss is an admin,
// and so is Auditor, who deletes their account. The reports are for reveals
// of years ago, a different set each run, and are removed by radiaAgents().
async function agentReportChecks(seeing, { boss }, made) {
  console.log("\nRadia Agents: weekly reports");
  const MINUTE = 60_000;
  const WEEK = 7 * DAY;
  const isId = (value) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(value ?? "");
  const iso = (time) => new Date(time).toISOString();
  const { previous: latest } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);
  // A reveal from 6 to 13 years ago, and the weeks after it.
  const first = latest - (320 + Math.floor(Math.random() * 350)) * WEEK;
  const reveal = (week) => {
    const at = first + week * WEEK;
    const date = brisbaneDateOf(at);
    made.reports.add(date);
    return { at: iso(at), date };
  };
  const recent = (stamp) => Math.abs(Date.parse(stamp ?? "") - serverNow()) < 2 * MINUTE;

  const auditor = await createTestPerson("Auditor");
  {
    const { error } = await admin.from("admins").insert({ user_id: auditor.id });
    check("(Auditor is an admin too)", !error, error?.message);
  }

  const start = async ({ at }, { again = false, origin = "written" } = {}) => {
    const { data, error } = await admin.rpc("agent_start_report", { p_reveal_at: at, p_origin: origin, p_again: again });
    const rows = Array.isArray(data) ? data : data ? [data] : [];
    return { error, rows, row: rows[0] ?? null, report: rows[0]?.report_id ?? null, run: rows[0]?.run_id ?? null };
  };
  const save = async ({ report, run }, { figures = null, messages = [], cost = 0 } = {}) =>
    (await admin.rpc("agent_save_report_step", { p_report_id: report, p_run_id: run, p_figures: figures, p_messages: messages, p_microdollars: cost })).error;
  const publish = async ({ report, run }, words) => (await admin.rpc("agent_publish_report", { p_report_id: report, p_run_id: run, p_words: words })).error;
  const fail = async ({ report, run }, problem) => (await admin.rpc("agent_report_failed", { p_report_id: report, p_run_id: run, p_problem: problem })).error;
  const list = async (client = boss.client) => {
    const { data, error } = await client.rpc("agent_list_reports");
    return { error, rows: data ?? [] };
  };
  const listed = async ({ date }, client) => (await list(client)).rows.find((row) => row.reveal_date === date) ?? null;
  const read = async (date, client = boss.client) => {
    const answer = await client.rpc("agent_read_report", { p_reveal_date: date });
    return { error: answer.error, rows: answer.data ?? [], row: agentRow(answer) };
  };
  const recommendations = async (date, client = boss.client) => {
    const { data, error } = await client.rpc("agent_list_recommendations", { p_reveal_date: date });
    return { error, rows: data ?? [] };
  };
  const mark = async (id, status, note = null, client = boss.client) => (await client.rpc("agent_mark_recommendation", { p_id: id, p_status: status, p_note: note })).error;

  const suggestion = (title, changes = {}) => ({
    title, what: `Do ${title}`, evidence: `Why ${title}`, measure: "At least 50 people pick", check_on: "2031-02-03", area: "Product", effort: "Low", confidence: "Medium", ...changes,
  });
  const wordsOf = (headline, actions = []) => ({
    headline, summary: ["One.", "Two.", "Three."], actions, follow_ups: [], insights: { retention: ["Steady."], engagement: [], growth: [] }, tables: [],
  });
  const parts = (row) => Object.fromEntries(Object.keys(suggestion("")).map((key) => [key, row?.[key]]));
  // Makes a report's run as it would be this much later: every time kept with
  // it moves back by that much, but not the reveal it's for.
  const moveBack = async ({ report }, by) => {
    const { data, error } = await admin.from("agent_reports").select("*").eq("id", report ?? randomUUID());
    const moved = Object.entries(data?.[0] ?? {}).filter(([name, value]) => !/reveal/.test(name) && /^\d{4}-\d\d-\d\dT/.test(String(value)));
    const changed = moved.length === 0 ? null : await admin.from("agent_reports").update(Object.fromEntries(moved.map(([name, value]) => [name, iso(Date.parse(value) - by)]))).eq("id", report);
    if (error || !changed || changed.error) check("(A report can be made older)", false, agentWhy(error ?? changed?.error));
  };

  // --- Starting one ----------------------------------------------------------------------
  const week1 = reveal(0);
  const starts = await Promise.all([start(week1), start(week1), start(week1)]);
  const one = starts.find(({ row }) => row) ?? starts[0];
  check(
    "Of three starts for a reveal at the same moment, one writes its report",
    starts.every(({ error }) => !error) && starts.filter(({ row }) => row).length === 1 && isId(one.report) && isId(one.run),
    starts.map(({ error, rows }) => (error ? agentWhy(error) : `${rows.length} rows`)).join("; "),
  );
  check(
    "A new report has no messages and has cost nothing",
    Boolean(one.row) && !one.row.figures && isDeepStrictEqual(one.row.messages ?? [], []) && Number(one.row.microdollars) === 0 && Object.keys(one.row).sort().join() === "figures,messages,microdollars,report_id,run_id",
    JSON.stringify(one.row),
  );
  {
    const { error, rows } = await list();
    const same = rows.filter((row) => row.reveal_date === week1.date);
    check(
      "The list has it once, as being written",
      !error && same.length === 1 && same[0].status === "writing" && same[0].origin === "written" && same[0].headline === null && same[0].published_at === null,
      error ? agentWhy(error) : JSON.stringify(same),
    );
  }
  {
    const answers = [];
    for (const ago of [0, 60 * MINUTE, DAY - 5 * MINUTE, -WEEK]) answers.push((await start({ at: iso(serverNow() - ago) })).error);
    check("A reveal less than 24 hours old, or still to come, is refused (22023)", answers.every((error) => error?.code === "22023"), answers.map(agentWhy).join("; "));
  }

  // --- Its steps, and carrying on ------------------------------------------------------------
  const FIGURES = { headline: { visits: { now: 12, before: 9 } } };
  const ASKED = [{ role: "user", content: "Write the report." }, { role: "assistant", content: [{ type: "text", text: "Looking." }] }];
  const FOUND = [{ role: "user", content: [{ type: "text", text: "Found 12." }] }];
  {
    const errors = [await save(one, { figures: FIGURES }), await save(one, { messages: ASKED, cost: 1200 }), await save(one, { messages: FOUND, cost: 3400 })];
    const { error, rows } = await start(week1);
    check("Each step of a report is saved", errors.every((each) => !each), errors.map(agentWhy).join("; "));
    check("A report that's being written isn't started again", !error && rows.length === 0, error ? agentWhy(error) : `${rows.length} rows`);
  }
  {
    await moveBack(one, 4 * MINUTE);
    const soon = await start(week1);
    check("...nor after 4 minutes", !soon.error && soon.rows.length === 0 && Boolean(one.run), agentWhy(soon.error));
    await moveBack(one, 2 * MINUTE + 10_000);
  }
  const two = await start(week1);
  check(
    "After 6 minutes it can be, by a new run, which carries on from the last step saved",
    !two.error && two.report === one.report && isId(two.run) && two.run !== one.run && isDeepStrictEqual(two.row.figures, FIGURES) && isDeepStrictEqual(two.row.messages, [...ASKED, ...FOUND]) && Number(two.row.microdollars) === 4600,
    two.error ? agentWhy(two.error) : JSON.stringify(two.row),
  );
  {
    const late = [await save(one, { messages: FOUND, cost: 1 }), await publish(one, wordsOf("Too late."))];
    await fail(one, "Too late");
    const again = await start(week1);
    check("The run that stopped can't save a step or publish (55000)", late.every((error) => error?.code === "55000") && (await listed(week1))?.status === "writing", late.map(agentWhy).join("; "));
    check("...nor end the new one", Boolean(two.run) && !again.error && again.rows.length === 0, again.error ? agentWhy(again.error) : `${again.rows.length} rows`);
  }

  // --- Publishing ---------------------------------------------------------------------------------
  const TWO = [suggestion("the first"), suggestion("the second", { area: "Outreach", effort: "High", confidence: "Low", check_on: "2031-03-04" })];
  const WORDS = wordsOf("Three in four people picked.", TWO);
  {
    const error = await publish(two, wordsOf("Half a report.", [suggestion("a whole one"), {}]));
    const { rows, error: reading } = await recommendations(week1.date);
    check(
      "With a broken action, nothing is published and no recommendation is made",
      Boolean(error) && !error.code.startsWith("PGRST") && !reading && rows.length === 0 && (await listed(week1))?.status === "writing",
      `${agentWhy(error)}; ${rows.length} made`,
    );
  }
  {
    const error = await publish(two, WORDS);
    const found = await read(week1.date);
    const { row } = found;
    check(
      "A published report can be read, with its figures, words and cost",
      !error && !found.error && found.rows.length === 1 && row.reveal_date === week1.date && row.status === "published" && row.origin === "written" && isDeepStrictEqual(row.figures, FIGURES) && isDeepStrictEqual(row.words, WORDS) && Number(row.microdollars) === 4600 && recent(row.published_at),
      error ? agentWhy(error) : JSON.stringify(row),
    );
    check("...and nothing else, such as what was said with Claude", Object.keys(row ?? {}).sort().join() === "figures,microdollars,origin,problem,published_at,reveal_date,status,words", Object.keys(row ?? {}).join());
    const line = await listed(week1);
    check("The list has its headline", line?.status === "published" && line.headline === WORDS.headline && recent(line.published_at) && Object.keys(line).sort().join() === "headline,origin,problem,published_at,reveal_date,status", JSON.stringify(line));
  }
  const suggested = (await recommendations(week1.date)).rows;
  check(
    "Its actions become recommendations, in order, each open",
    suggested.length === 2 && suggested.every((row) => isId(row.id) && row.reveal_date === week1.date && row.status === "open" && row.note === null && row.decided_by_name === null && row.decided_at === null) &&
      suggested[0].place < suggested[1].place && isDeepStrictEqual(suggested.map(parts), TWO),
    JSON.stringify(suggested),
  );
  check(
    "...with nothing else about them",
    Object.keys(suggested[0] ?? {}).sort().join() === "area,check_on,confidence,decided_at,decided_by_name,effort,evidence,id,measure,note,place,reveal_date,status,title,what",
    Object.keys(suggested[0] ?? {}).join(),
  );
  {
    const again = [await start(week1), await start(week1, { again: true })];
    const late = [await publish(two, wordsOf("Changed.")), await save(two, { figures: { headline: {} } })];
    const { row } = await read(week1.date);
    check("A published report is never written again", again.every(({ error, rows }) => !error && rows.length === 0), again.map(({ error, rows }) => (error ? agentWhy(error) : `${rows.length} rows`)).join("; "));
    check("...nor changed: its run is over (55000)", late.every((error) => error?.code === "55000") && isDeepStrictEqual(row?.words, WORDS) && isDeepStrictEqual(row?.figures, FIGURES), late.map(agentWhy).join("; "));
  }

  // --- Three failed tries ------------------------------------------------------------------------------
  const week2 = reveal(1);
  {
    const seen = [];
    let run = await start(week2);
    const report = run.report;
    await save(run, { figures: FIGURES, messages: ASKED, cost: 700 });
    for (const problem of ["Claude was busy.", "Claude was busy again.", "This month’s money is used up."]) {
      const error = await fail(run, problem);
      seen.push(error ? agentWhy(error) : (await listed(week2))?.status);
      run = await start(week2);
      seen.push(run.error ? agentWhy(run.error) : run.rows.length);
      if (run.row && !(run.report === report && isDeepStrictEqual(run.row.messages, ASKED))) seen.push("started from nothing");
    }
    check("A failed try can be followed by another straight away, from the last step saved; the third is the last", isDeepStrictEqual(seen, ["writing", 1, "writing", 1, "failed", 0]), seen.join(", "));
    const row = await listed(week2);
    check("A failed report says why, and isn't published", row?.status === "failed" && row.problem === "This month’s money is used up." && row.published_at === null, JSON.stringify(row));
    const again = await start(week2, { again: true });
    check("...and can be tried again when an admin asks", !again.error && again.rows.length === 1 && again.report === report && (await listed(week2))?.status === "writing", agentWhy(again.error));
    const error = await publish(again, wordsOf("Better late."));
    check("...and published", !error && (await listed(week2))?.headline === "Better late.", agentWhy(error));
  }

  // --- A test report, and an earlier one ------------------------------------------------------------------
  const week3 = reveal(2);
  {
    const run = await start(week3, { origin: "test" });
    const error = await publish(run, wordsOf("Made up."));
    check("A test report is marked as one", !run.error && !error && (await listed(week3))?.origin === "test", agentWhy(run.error ?? error));
  }
  const week0 = reveal(-1);
  const importing = (words, recommended) =>
    admin.rpc("agent_import_report", { p_reveal_date: week0.date, p_published_at: "2019-01-02T03:04:05.000Z", p_figures: FIGURES, p_words: words, p_recommendations: recommended });
  {
    const PAST = [{ ...suggestion("a shipped one"), status: "done", note: "It went out." }, { ...suggestion("an open one"), status: "open", note: null }];
    const { error } = await importing(wordsOf("An earlier week."), PAST);
    const { row } = await read(week0.date);
    check(
      "An earlier report can be added, marked as imported, published when it was, and costing nothing",
      !error && row?.status === "published" && row.origin === "imported" && Date.parse(row.published_at) === Date.parse("2019-01-02T03:04:05.000Z") && Number(row.microdollars) === 0 && row.words?.headline === "An earlier week." && isDeepStrictEqual(row.figures, FIGURES),
      error ? agentWhy(error) : JSON.stringify(row),
    );
    const { rows } = await recommendations(week0.date);
    check(
      "...with its recommendations and what became of them",
      isDeepStrictEqual(rows.map((each) => [each.title, each.status, each.note]), [["a shipped one", "done", "It went out."], ["an open one", "open", null]]),
      JSON.stringify(rows),
    );
    await importing(wordsOf("Changed."), [suggestion("another")]);
    const after = await recommendations(week0.date);
    check("Adding it again changes nothing", rows.length === 2 && isDeepStrictEqual(after.rows, rows) && (await read(week0.date)).row?.words?.headline === "An earlier week.", JSON.stringify(after.rows));
  }

  // --- Reading them -----------------------------------------------------------------------------------------
  const MINE = [week3.date, week2.date, week1.date, week0.date];
  for (const [who, client] of [["An admin", boss.client], ["Another admin", auditor.client], ["The app's server", admin]]) {
    const { error, rows } = await list(client);
    const mine = rows.map((row) => row.reveal_date).filter((date) => MINE.includes(date));
    const dates = rows.map((row) => row.reveal_date);
    check(`${who} can list every report, newest first`, !error && isDeepStrictEqual(mine, MINE) && isDeepStrictEqual(dates, [...dates].sort().reverse()), error ? agentWhy(error) : dates.join());
    const newest = rows.find((row) => row.status === "published")?.reveal_date;
    const [given, latestOne, all] = [await read(week1.date, client), await read(null, client), await recommendations(null, client)];
    check(`${who} can read one, and the latest published without a date`, given.row?.words?.headline === WORDS.headline && Boolean(newest) && latestOne.rows.length === 1 && latestOne.row.reveal_date === newest, agentWhy(given.error ?? latestOne.error));
    check(`${who} can list every report's recommendations at once`, !all.error && [week0.date, week1.date].every((date) => all.rows.filter((row) => row.reveal_date === date).length === 2), agentWhy(all.error));
  }
  {
    const nothing = [await read(reveal(40).date), await recommendations(reveal(40).date)];
    check("A date with no report gives nothing", nothing.every(({ error, rows }) => !error && rows.length === 0), nothing.map(({ error }) => agentWhy(error)).join("; "));
  }

  // --- Marking a recommendation ---------------------------------------------------------------------------------
  const target = suggested[0]?.id ?? randomUUID();
  const marked = async () => (await recommendations(week1.date)).rows.find((row) => row.id === target) ?? null;
  {
    const error = await mark(target, "done", "Shipped on Tuesday");
    const row = await marked();
    check("An admin can mark one done, with a note, and it says who and when", !error && row?.status === "done" && row.note === "Shipped on Tuesday" && row.decided_by_name === `Test Boss ${runId}` && recent(row.decided_at), error ? agentWhy(error) : JSON.stringify(row));
    const second = await mark(target, "dropped", "Not worth it", auditor.client);
    const then = await marked();
    check("When two admins mark the same one, the last counts", !second && then?.status === "dropped" && then.note === "Not worth it" && then.decided_by_name === `Test Auditor ${runId}`, second ? agentWhy(second) : JSON.stringify(then));
    const reopened = await mark(target, "open", null);
    const open = await marked();
    check("One can be open again, and the other stays as it was", !reopened && open?.status === "open" && !open.note && (await recommendations(week1.date)).rows.find((each) => each.id !== target)?.decided_at === null, reopened ? agentWhy(reopened) : JSON.stringify(open));
  }
  {
    const longest = await mark(target, "done", "é".repeat(500));
    const errors = [await mark(target, "done", "n".repeat(501)), await mark(target, "finished", "Hm"), await mark(target, null, "Hm")];
    const row = await marked();
    check("A note can be 500 characters", !longest && row?.note === "é".repeat(500), agentWhy(longest));
    check("A longer note, or another status, is refused (22023) and changes nothing", errors.every((error) => error?.code === "22023") && row?.status === "done", errors.map(agentWhy).join("; "));
    const unknown = await mark(randomUUID(), "done");
    check("Marking one that doesn't exist is refused (P0002)", unknown?.code === "P0002", agentWhy(unknown));
  }

  // --- Who may --------------------------------------------------------------------------------------------------------
  // Sam owns Radia for these, without being an admin. radiaAgents() puts the
  // real owner back, even if this stops part-way.
  {
    const { data: settings, error } = await admin.from("app_settings").select("owner_id, auto_friend_owner").single();
    if (error) throw new Error(`Couldn't read app_settings: ${error.message}`);
    settingsToRestore = { owner_id: settings.owner_id, auto_friend_owner: settings.auto_friend_owner };
    const { error: changing } = await admin.from("app_settings").update({ owner_id: seeing.sam.id, auto_friend_owner: false }).eq("id", true);
    const { data: now } = await admin.from("app_settings").select("owner_id").single();
    check("(Sam is the owner, and not an admin)", !changing && now?.owner_id === seeing.sam.id, changing?.message);
  }
  const outsiders = agentOutsiders(seeing).map(([who, client]) => [client === seeing.sam.client ? "the owner, who isn't an admin" : who, client]);
  const everyone = [["an admin", boss.client], ["another admin", auditor.client], ...outsiders];
  const was = { report: (await read(week1.date)).row, recommendations: (await recommendations(week1.date)).rows };
  for (const [name, args] of [
    ["agent_list_reports", undefined],
    ["agent_read_report", { p_reveal_date: week1.date }],
    ["agent_read_report", { p_reveal_date: null }],
    ["agent_list_recommendations", { p_reveal_date: null }],
    ["agent_mark_recommendation", { p_id: target, p_status: "dropped", p_note: "hacked" }],
  ]) {
    const answered = await agentNotRefused(outsiders, name, args);
    check(`${name}(${Object.values(args ?? {})[0] === null ? "null" : ""}) is refused (42501) for everyone who isn't an admin, logged out included`, answered.length === 0, answered.join("; "));
  }
  {
    const error = await mark(target, "dropped", "By nobody", admin);
    check("The app's server can't mark a recommendation (42501)", error?.code === "42501", agentWhy(error));
  }
  const ids = { p_report_id: two.report ?? randomUUID(), p_run_id: two.run ?? randomUUID() };
  for (const [name, args] of [
    ["agent_start_report", { p_reveal_at: reveal(3).at, p_origin: "written", p_again: true }],
    ["agent_save_report_step", { ...ids, p_figures: {}, p_messages: [], p_microdollars: 0 }],
    ["agent_publish_report", { ...ids, p_words: wordsOf("hacked") }],
    ["agent_report_failed", { ...ids, p_problem: "hacked" }],
    ["agent_import_report", { p_reveal_date: reveal(3).date, p_published_at: iso(serverNow()), p_figures: {}, p_words: wordsOf("hacked"), p_recommendations: [] }],
  ]) {
    const answered = await agentNotRefused(everyone, name, args);
    check(`${name}() is refused (42501) for everyone but the server, admins included`, answered.length === 0, answered.join("; "));
  }
  {
    const wrong = [];
    for (const [who, client] of everyone) {
      for (const [table, id, change] of [["agent_reports", two.report, { status: "failed" }], ["agent_recommendations", target, { title: "hacked" }]]) {
        const tried = [
          await client.from(table).select("*").limit(1),
          await client.from(table).update(change).eq("id", id ?? randomUUID()),
          await client.from(table).delete().eq("id", id ?? randomUUID()),
          await client.from(table).insert(change),
        ];
        if (tried.some(({ error }) => error?.code !== "42501")) wrong.push(`${who}, ${table}: ${tried.map(({ error }) => agentWhy(error)).join(", ")}`);
      }
    }
    const now = { report: (await read(week1.date)).row, recommendations: (await recommendations(week1.date)).rows };
    check("Nobody reads or changes the tables directly, admins included (42501)", wrong.length === 0 && was.recommendations.length === 2 && isDeepStrictEqual(now, was), wrong.slice(0, 4).join("; "));
  }

  // --- The figures a report is made from ----------------------------------------------------------------------------------
  {
    const days = { p_from: "2020-03-01", p_to: "2020-03-05" };
    const weeks = { p_latest: "2020-03-08T03:00:00.000Z", p_weeks: 1 };
    const since = { p_since: iso(serverNow() - 7 * DAY) };
    const needed = [
      ["admin_user_totals", undefined], ["admin_daily_activity", days], ["admin_pick_rate", { p_reveal_at: iso(latest) }], ["admin_churn", { p_reveal_at: iso(latest) }],
      ["admin_timing_summary", since], ["admin_timing_daily", { p_kind: "preview-start", ...days }], ["admin_timing_breakdown", { p_kind: "preview-start", ...since }],
      ["admin_daily_playbacks", days], ["admin_playback_months", { p_today: "2020-03-05" }], ["admin_daily_spotify_opens", days], ["admin_spotify_open_months", { p_today: "2020-03-05" }],
      ["admin_daily_suggestion_friends", days], ["admin_suggestion_friend_totals", undefined], ["admin_gif_comment_counts", days], ["admin_gif_comment_total", undefined],
      ["admin_retention_weeks", weeks], ["admin_cohorts", weeks], ["admin_mix_prompts", undefined], ["admin_notification_stats", undefined],
      ["admin_golden_record_weeks", weeks], ["admin_daily_golden_records", days], ["admin_golden_record_months", { p_today: "2020-03-05" }], ["admin_feedback_summary", undefined],
    ];
    for (const [name, args] of needed) {
      const { data, error } = await admin.rpc(name, args);
      check(`The app's server can call ${name}(), for the report's figures`, !error && data !== undefined, agentWhy(error));
    }
  }
  {
    const answered = [];
    for (const [name, args] of [
      ["admin_users", undefined], ["admin_users", { p_latest: iso(latest) }], ["admin_feedback", undefined], ["admin_mix_schedule", undefined], ["admin_save_mix_draft", { p_opens_on: "2020-03-03", p_prompt: "hacked" }], ["admin_confirm_mix_prompt", { p_opens_on: "2020-03-03", p_prompt: "hacked" }],
      ["admin_unconfirm_mix_prompt", { p_opens_on: "2020-03-03" }], ["admin_usage_heatmap", { p_from: "2020-03-01", p_to: "2020-03-05" }], ["admin_mix_timeline", { p_prompt_id: randomUUID() }],
    ]) {
      const { error } = await admin.rpc(name, args);
      if (error?.code !== "42501") answered.push(`${name}: ${agentWhy(error)}`);
    }
    // Only meaningful once it can call the others.
    const { error } = await admin.rpc("admin_user_totals");
    check("...but not the Users page's (admin_users), what people wrote in the survey, the Midweek Mix schedule, or any other (42501)", answered.length === 0 && !error, answered.join("; ") || agentWhy(error));
  }

  // --- When accounts joined, without who they are ------------------------------------------------------------------------------
  {
    // Either side of midnight in Brisbane, on days nobody else joined.
    const early = await createTestPerson("Early", { logIn: false });
    const later = await createTestPerson("Later", { logIn: false });
    const problems = [
      (await admin.from("profiles").update({ created_at: "2019-05-04T13:59:00.000Z" }).eq("id", early.id)).error,
      (await admin.from("profiles").update({ created_at: "2019-05-04T14:00:00.000Z" }).eq("id", later.id)).error,
    ].filter(Boolean);
    const { data, error } = await admin.rpc("agent_join_days");
    const { data: users, error: usersError } = await boss.client.rpc("admin_users");
    const counts = new Map();
    for (const { created_at } of users ?? []) counts.set(brisbaneDateOf(Date.parse(created_at)), (counts.get(brisbaneDateOf(Date.parse(created_at))) ?? 0) + 1);
    const expected = [...counts].sort(([one], [other]) => (one < other ? -1 : 1)).map(([day, accounts]) => ({ day, accounts }));
    check(
      "agent_join_days() gives the app's server how many accounts joined each Brisbane day, oldest first, and nothing else",
      !error && !usersError && problems.length === 0 && counts.get("2019-05-04") === 1 && counts.get("2019-05-05") === 1 && isDeepStrictEqual(data, expected),
      error || usersError || problems.length > 0 ? agentWhy(error ?? usersError ?? problems[0]) : JSON.stringify({ data: data?.slice(0, 4), expected: expected.slice(0, 4) }),
    );
    const answered = await agentNotRefused(everyone, "agent_join_days", undefined);
    check("agent_join_days() is refused (42501) for everyone but the server, admins included", answered.length === 0, answered.join("; "));
    const pages = await boss.client.rpc("admin_users", { p_latest: iso(latest) });
    check("...and the Users page still works for an admin, once the server has its own", !error && !pages.error && pages.data.length > 0, agentWhy(pages.error ?? error));
    await deletePerson(early);
    await deletePerson(later);
  }
  await restoreSettings();

  // --- An account that goes --------------------------------------------------------------------------------------------------
  {
    const error = await mark(target, "done", "Mine", auditor.client);
    const before = (await marked())?.decided_by_name;
    await deletePerson(auditor);
    const row = await marked();
    check(
      "When the admin who marked one goes, it stays as it was, and names no one",
      !error && before === `Test Auditor ${runId}` && row?.status === "done" && row.note === "Mine" && row.decided_by_name === null && Boolean(row.decided_at),
      error ? agentWhy(error) : JSON.stringify({ before, row }),
    );
  }
}

// The admin centre's Performance page: admin_timing_daily and
// admin_timing_breakdown, half-up rounding in every admin percentile, the
// 1 000-row limit on admin_daily_activity with no start date, two record_timings
// batches at once near the cap, and an admin who's been removed. No new
// account logs in: it reuses adminFigures()'s Boss (an admin, whose friend and
// group-mate are whoCanSeeWhat()'s friend and group-mate) and Late (made with
// the secret key, never logs in), who holds the made-up timings. Timings go in
// a year chosen from this run's id (2040 to 2079), so neither real timings nor
// (usually) another run's fall in the same days; the summary's rounding check
// uses 2085, after them all.
async function adminPerformance({ sam, friend, groupMate: mate, stranger }, { boss, late }) {
  console.log("\nThe admin centre: figures for the Performance page");
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const iso = (time) => new Date(time).toISOString();
  const Y = 2040 + (parseInt(runId, 16) % 40);
  const asAdmin = (name, args) => boss.client.rpc(name, args);
  const answer = async (name, args) => {
    const { data, error } = await asAdmin(name, args);
    return error ? { error: error.code, message: error.message } : data;
  };
  const timing = (kind, ms, ok, recordedAt, detail = null) => ({ user_id: late.id, kind, ms, ok, detail, recorded_at: recordedAt });
  const none = { p50: null, p90: null, p95: null, p99: null };
  const all = (value) => ({ p50: value, p90: value, p95: value, p99: value });

  // --- Refused for everyone but admins ------------------------------------------
  const refusedCallers = [
    ["a stranger", stranger.client],
    ["an admin's friend", friend.client],
    ["an admin's group-mate", mate.client],
    ["a logged-in non-admin", sam.client],
    ["a logged-out visitor", loggedOut],
  ];
  const newCalls = [
    ["admin_timing_daily", { p_kind: "song-search", p_from: `${Y}-03-02`, p_to: `${Y}-03-06` }],
    ["admin_timing_breakdown", { p_kind: "preview-start", p_since: `${Y}-06-01T00:00:00.000Z` }],
  ];

  // --- Setting up the timings ----------------------------------------------------------
  // Song searches across Brisbane days 2 to 6 March (Brisbane is UTC+10):
  //   1 March 13:59 UTC is still 1 March in Brisbane (before the range);
  //   1 March 14:00 UTC is midnight on 2 March in Brisbane;
  //   2 March 23:30 UTC is 9:30am on 3 March in Brisbane;
  //   6 March 14:00 UTC is 7 March in Brisbane (after the range).
  // Previews from 1 June for the breakdown, and people searches in 2085.
  {
    const { error } = await admin.from("timings").insert([
      timing("song-search", 7777, true, `${Y}-03-01T13:59:00.000Z`),
      timing("song-search", 100, true, `${Y}-03-01T14:00:00.000Z`),
      timing("song-search", 101, true, `${Y}-03-02T13:59:00.000Z`),
      timing("song-search", 5000, false, `${Y}-03-02T05:00:00.000Z`),
      timing("song-search", 400, true, `${Y}-03-02T23:30:00.000Z`),
      timing("song-search-server", 50, true, `${Y}-03-04T02:00:00.000Z`),
      ...[100, 200, 300, 400, 500, 600, 700, 800, 900, 1000].map((ms) => timing("song-search", ms, true, `${Y}-03-05T02:00:00.000Z`)),
      timing("song-search", 6000, false, `${Y}-03-05T03:00:00.000Z`),
      timing("song-search", 6000, false, `${Y}-03-06T02:00:00.000Z`),
      timing("song-search", 7000, false, `${Y}-03-06T03:00:00.000Z`),
      timing("song-search", 9999, true, `${Y}-03-06T14:00:00.000Z`),

      timing("preview-start", 9999, true, `${Y}-05-31T23:59:59.000Z`, "itunes"),
      timing("preview-start", 300, true, `${Y}-06-01T00:00:00.000Z`, "deezer"),
      timing("preview-start", 500, true, `${Y}-06-01T01:00:00.000Z`, "deezer"),
      timing("preview-start", 100, true, `${Y}-06-01T01:00:00.000Z`, "itunes"),
      timing("preview-start", 101, true, `${Y}-06-01T01:00:00.000Z`, "itunes"),
      timing("preview-start", 3000, false, `${Y}-06-01T01:00:00.000Z`, "itunes"),
      timing("preview-start", 50, true, `${Y}-06-01T01:00:00.000Z`),
      timing("preview-start", 70, true, `${Y}-06-01T01:00:00.000Z`),
      timing("preview-start", 4000, false, `${Y}-06-01T01:00:00.000Z`, "broken"),
      timing("preview-start", 4000, false, `${Y}-06-01T02:00:00.000Z`, "broken"),
      timing("page-lcp", 1000, true, `${Y}-06-01T01:00:00.000Z`, "home"),

      timing("people-search", 100, true, "2085-06-01T00:00:00.000Z"),
      timing("people-search", 101, true, "2085-06-01T00:00:00.000Z"),
    ]);
    check("(Setting up the Performance page's timings with the secret key worked)", !error, error?.message);
  }

  for (const [name, args] of newCalls) {
    const answered = [];
    for (const [who, client] of refusedCallers) {
      const { data, error } = await client.rpc(name, args);
      if (error?.code !== "42501") answered.push(`${who}: ${error ? error.code : `answered ${JSON.stringify(data)?.length ?? 0} characters`}`);
    }
    check(`${name}() is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors`, answered.length === 0, answered.join("; "));
    const { error } = await asAdmin(name, args);
    check(`...and ${name}() answers for an admin`, !error, error ? `${error.code} ${error.message}` : undefined);
  }

  // --- admin_timing_daily ----------------------------------------------------------------
  const daily = (kind, from, to) => answer("admin_timing_daily", { p_kind: kind, p_from: from, p_to: to });
  {
    const rows = await daily("song-search", `${Y}-03-02`, `${Y}-03-06`);
    const expected = [
      { day: `${Y}-03-02`, samples: 2, failures: 1, ...all(101) },
      { day: `${Y}-03-03`, samples: 1, failures: 0, ...all(400) },
      { day: `${Y}-03-04`, samples: 0, failures: 0, ...none },
      { day: `${Y}-03-05`, samples: 10, failures: 1, p50: 550, p90: 910, p95: 955, p99: 991 },
      { day: `${Y}-03-06`, samples: 0, failures: 2, ...none },
    ];
    check(
      "admin_timing_daily() gives every Brisbane day in order, with that kind's successful samples, failures and percentiles, and zeros and nulls for empty days",
      isDeepStrictEqual(rows, expected),
      JSON.stringify(rows),
    );
    const byDay = Object.fromEntries((Array.isArray(rows) ? rows : []).map((row) => [row.day, row]));
    check(
      "...counting a timing at 14:00 UTC (midnight in Brisbane) in the new day, and one at 13:59 UTC in the old one",
      byDay[`${Y}-03-02`]?.samples === 2 && Array.isArray(rows) && rows.length === 5 && rows[0].day === `${Y}-03-02`,
      JSON.stringify(byDay[`${Y}-03-02`]),
    );
    check("...and one at 23:30 UTC in the next Brisbane day", byDay[`${Y}-03-03`]?.samples === 1 && byDay[`${Y}-03-03`]?.p50 === 400, JSON.stringify(byDay[`${Y}-03-03`]));
    check("...with every percentile of a single successful timing equal to it", isDeepStrictEqual(byDay[`${Y}-03-03`], { day: `${Y}-03-03`, samples: 1, failures: 0, ...all(400) }), JSON.stringify(byDay[`${Y}-03-03`]));
    check("...leaving out timings of other kinds", isDeepStrictEqual(byDay[`${Y}-03-04`], { day: `${Y}-03-04`, samples: 0, failures: 0, ...none }), JSON.stringify(byDay[`${Y}-03-04`]));
    check("...rounding half up (successful timings of 100 and 101 give a p50 of 101)", byDay[`${Y}-03-02`]?.p50 === 101, JSON.stringify(byDay[`${Y}-03-02`]));
    check("...with null percentiles on a day of only failures", isDeepStrictEqual(byDay[`${Y}-03-06`], { day: `${Y}-03-06`, samples: 0, failures: 2, ...none }), JSON.stringify(byDay[`${Y}-03-06`]));
    check("...and never whose timings they were", Array.isArray(rows) && !JSON.stringify(rows).includes(late.id) && !/Test Late/.test(JSON.stringify(rows)));
  }
  {
    const rows = await daily("song-search", `${Y}-03-03`, `${Y}-03-03`);
    check("...one row for a one-day range", isDeepStrictEqual(rows, [{ day: `${Y}-03-03`, samples: 1, failures: 0, ...all(400) }]), JSON.stringify(rows));
  }
  {
    // Late's song searches all fall on or before 7 March (Brisbane).
    const rows = await daily("song-search", `${Y}-03-08`, `${Y}-03-10`);
    const zero = (day) => ({ day, samples: 0, failures: 0, ...none });
    check(
      "...every day zero for a kind with timings only before the range",
      isDeepStrictEqual(rows, [zero(`${Y}-03-08`), zero(`${Y}-03-09`), zero(`${Y}-03-10`)]),
      JSON.stringify(rows),
    );
  }
  {
    const ninety = await daily("song-search", `${Y}-01-01`, `${Y}-03-31`);
    const year = await daily("page-lcp", `${Y}-01-01`, `${Y}-12-31`);
    const daysInYear = Y % 4 === 0 ? 366 : 365;
    check(
      "...and answers for 90 days and for a whole year",
      Array.isArray(ninety) && ninety.length === (Y % 4 === 0 ? 91 : 90) && Array.isArray(year) && year.length === daysInYear &&
        year[0].day === `${Y}-01-01` && year.at(-1).day === `${Y}-12-31`,
      JSON.stringify({ ninety: Array.isArray(ninety) ? ninety.length : ninety, year: Array.isArray(year) ? year.length : year }),
    );
  }
  {
    const refused = [
      ["an unknown kind", await daily("page-cls", `${Y}-03-02`, `${Y}-03-06`)],
      ["no start date", await daily("song-search", null, `${Y}-03-06`)],
      ["no end date", await daily("song-search", `${Y}-03-02`, null)],
      ["an end before the start", await daily("song-search", `${Y}-03-06`, `${Y}-03-05`)],
      ["a range of over 366 days", await daily("song-search", `${Y}-01-01`, `${Y + 1}-01-10`)],
    ];
    const wrong = refused.filter(([, result]) => result?.error !== "22023").map(([label, result]) => `${label}: ${JSON.stringify(result).slice(0, 80)}`);
    check("...and refuses (22023) an unknown kind, a missing date, an end before the start, or a range over 366 days", wrong.length === 0, wrong.join("; "));
  }

  // --- admin_timing_breakdown ----------------------------------------------------------------
  const breakdown = (kind, since) => answer("admin_timing_breakdown", { p_kind: kind, p_since: since });
  {
    const rows = await breakdown("preview-start", `${Y}-06-01T00:00:00.000Z`);
    const expected = [
      { detail: "deezer", samples: 2, failures: 0, p50: 400, p90: 480, p95: 490, p99: 498 },
      { detail: "itunes", samples: 2, failures: 1, ...all(101) },
      { detail: null, samples: 2, failures: 0, p50: 60, p90: 68, p95: 69, p99: 70 },
      { detail: "broken", samples: 0, failures: 2, ...none },
    ];
    check(
      "admin_timing_breakdown() gives one row per detail (a missing detail its own row) since then, most samples first, then by detail with the missing one last",
      isDeepStrictEqual(rows, expected),
      JSON.stringify(rows),
    );
    const byDetail = new Map((Array.isArray(rows) ? rows : []).map((row) => [row.detail, row]));
    check("...counting a timing at exactly p_since but not one a second before", byDetail.get("deezer")?.p50 === 400 && byDetail.get("itunes")?.samples === 2, JSON.stringify([byDetail.get("deezer"), byDetail.get("itunes")]));
    check("...rounding half up (successful timings of 100 and 101 give a p50 of 101)", byDetail.get("itunes")?.p50 === 101, JSON.stringify(byDetail.get("itunes")));
    check("...with zero samples and null percentiles for a detail with only failures", isDeepStrictEqual(byDetail.get("broken"), { detail: "broken", samples: 0, failures: 2, ...none }), JSON.stringify(byDetail.get("broken")));
    check("...leaving out other kinds' details", Array.isArray(rows) && !byDetail.has("home"), JSON.stringify(rows));
    check("...and never whose timings they were", Array.isArray(rows) && !JSON.stringify(rows).includes(late.id) && !/Test Late/.test(JSON.stringify(rows)));
  }
  {
    const rows = await breakdown("preview-start", `${Y}-06-01T01:30:00.000Z`);
    check(
      "...and only timings recorded at or after p_since",
      isDeepStrictEqual(rows, [{ detail: "broken", samples: 0, failures: 1, ...none }]),
      JSON.stringify(rows),
    );
  }
  {
    const result = await breakdown("page-cls", `${Y}-06-01T00:00:00.000Z`);
    check("...and refuses (22023) an unknown kind", result?.error === "22023", JSON.stringify(result).slice(0, 80));
  }

  // --- Half-up rounding in admin_timing_summary ----------------------------------------------------
  {
    const { data, error } = await asAdmin("admin_timing_summary", { p_since: "2085-01-01T00:00:00.000Z" });
    const row = (Array.isArray(data) ? data : []).find((entry) => entry.kind === "people-search");
    check(
      "admin_timing_summary() rounds half up (successful timings of 100 and 101 give a p50 of 101)",
      !error && isDeepStrictEqual(row, { kind: "people-search", samples: 2, failures: 0, ...all(101) }),
      error ? `${error.code} ${error.message}` : JSON.stringify(row),
    );
  }

  // --- admin_daily_activity with no start date ------------------------------------------------------
  // Late's visit on 1 February 2001 is the earliest anyone has.
  {
    const { error } = await admin
      .from("activity_days")
      .insert({ user_id: late.id, day: "2001-02-01", visits: 2, last_seen_at: "2001-02-01T05:00:00.000Z" });
    check("(Adding a visit in 2001 with the secret key worked)", !error, error?.message);
    const activity = (from, to) => answer("admin_daily_activity", { p_from: from, p_to: to });
    const long = await activity(null, "2003-12-31");
    check(
      "admin_daily_activity() with no start date starts 999 days before the end when the earliest day is further back, giving exactly 1 000 rows",
      Array.isArray(long) && long.length === 1000 && long[0].day === "2001-04-06" && long.at(-1).day === "2003-12-31" &&
        long.every((row) => row.active_users === 0 && row.visits === 0),
      Array.isArray(long) ? JSON.stringify({ rows: long.length, first: long[0]?.day, last: long.at(-1)?.day }) : JSON.stringify(long),
    );
    const short = await activity(null, "2001-02-03");
    check(
      "...and from the earliest recorded day when that's later",
      isDeepStrictEqual(short, [
        { day: "2001-02-01", active_users: 1, visits: 2 },
        { day: "2001-02-02", active_users: 0, visits: 0 },
        { day: "2001-02-03", active_users: 0, visits: 0 },
      ]),
      JSON.stringify(short),
    );
  }

  // --- Two record_timings batches at once near the cap ------------------------------------------------
  {
    const event = { kind: "song-search", ms: 420, ok: true, detail: null };
    const batch = Array.from({ length: 10 }, () => event);
    const inLastHour = async () => {
      const { count } = await admin
        .from("timings")
        .select("id", { count: "exact", head: true })
        .eq("user_id", boss.id)
        .gte("recorded_at", iso(serverNow() - 55 * MINUTE))
        .lte("recorded_at", iso(serverNow() + 5 * MINUTE));
      return count;
    };
    // Boss's earlier timings move out of the last hour, then 190 go in 10 minutes ago.
    const errors = [
      (await admin.from("timings").update({ recorded_at: iso(serverNow() - 2 * HOUR) }).eq("user_id", boss.id)).error,
      (await admin.from("timings").insert(Array.from({ length: 190 }, () => ({ ...event, user_id: boss.id, recorded_at: iso(serverNow() - 10 * MINUTE) })))).error,
    ].filter(Boolean);
    const results = await Promise.all([
      boss.client.rpc("record_timings", { p_events: batch }),
      boss.client.rpc("record_timings", { p_events: batch }),
    ]);
    const succeeded = results.filter((result) => !result.error && result.data === 10).length;
    const refused = results.filter((result) => result.error?.code === "54000").length;
    const stored = await inLastHour();
    check(
      "Two record_timings() batches of 10 at once, with 190 in the last hour: one is stored and the other refused (54000), leaving exactly 200",
      errors.length === 0 && succeeded === 1 && refused === 1 && stored === 200,
      errors[0]?.message ?? JSON.stringify({ results: results.map((result) => result.error?.code ?? result.data), stored }),
    );
  }

  // --- An admin who's been removed ---------------------------------------------------------------------
  {
    const { error: removeError } = await admin.from("admins").delete().eq("user_id", boss.id);
    const calls = [
      ["admin_daily_activity", { p_from: "2020-03-01", p_to: "2020-03-05" }],
      ["admin_user_totals", undefined],
      ["admin_pick_rate", { p_reveal_at: iso(weeklyTimesAround(serverNow(), REVEAL_SCHEDULE).previous) }],
      ["admin_users", undefined],
      ["admin_timing_summary", { p_since: iso(serverNow() - 7 * DAY) }],
      ...newCalls,
      ["admin_daily_playbacks", { p_from: "2020-03-01", p_to: "2020-03-05" }],
      ["admin_playback_months", { p_today: "2020-03-05" }],
      ["admin_daily_spotify_opens", { p_from: "2020-03-01", p_to: "2020-03-05" }],
      ["admin_spotify_open_months", { p_today: "2020-03-05" }],
      ["admin_retention_weeks", { p_latest: "2020-03-08T03:00:00.000Z", p_weeks: 1 }],
      ["admin_cohorts", { p_latest: "2020-03-08T03:00:00.000Z", p_weeks: 1 }],
      ["admin_usage_heatmap", { p_from: "2020-03-01", p_to: "2020-03-05" }],
    ];
    const answered = [];
    for (const [name, args] of calls) {
      const { error } = await boss.client.rpc(name, args);
      if (error?.code !== "42501") answered.push(`${name}: ${error ? error.code : "answered"}`);
    }
    check(
      "An account removed from admins is refused (42501) by every admin_* function straight away",
      !removeError && answered.length === 0,
      removeError?.message ?? answered.join("; "),
    );
  }
}

// Playback tracking: playback_days (one row per person per Brisbane date,
// with a play count), record_playback(), and the admin-only functions behind
// the Overview's Playbacks chart and card (admin_daily_playbacks,
// admin_playback_months) and the Users table's Playbacks column (admin_users).
// Nobody reads or writes playback_days directly, their own rows included.
// To keep logins down, no new account logs in: it reuses whoCanSeeWhat()'s
// Sam, friend, group-mate and stranger, and adminFigures()'s Boss (an admin,
// whose friend and group-mate are whoCanSeeWhat()'s) and Late (never played).
// Two more accounts are made with the secret key and never log in: Gamma and
// Delta (deleted part-way through), whose playbacks are filled in with the
// secret key in December of a year chosen from this run's id (1950 to 1989)
// and the January and February after, so nobody else's fall in those months.
async function playbacks({ sam, friend, groupMate: mate, stranger }, { boss, late }) {
  console.log("\nPlayback tracking");
  const HOUR = 60 * 60 * 1000;
  // A Brisbane calendar date (UTC+10, no daylight saving), e.g. "2026-12-06".
  const brisbaneDay = (time) => new Date(time + 10 * HOUR).toISOString().slice(0, 10);
  const Y = oldYear(1950, 40);
  const N = Y + 1;
  const others = [
    ["a friend", friend],
    ["a group-mate", mate],
    ["a stranger", stranger],
  ];

  // What's really stored, read as the server (ignoring the rules).
  const playsOn = async (person, day) => {
    const { data } = await admin.from("playback_days").select("plays").eq("user_id", person.id).eq("day", day).maybeSingle();
    return data?.plays ?? 0;
  };
  const rowsOf = async (person) => {
    const { data } = await admin.from("playback_days").select("day, plays").eq("user_id", person.id).order("day");
    return data ?? [];
  };
  const recordPlayback = (client) => client.rpc("record_playback");
  const nothingUseful = (data) => data === null || data === undefined || data === "";

  // An account made with the secret key that never logs in.
  const createWithoutLogin = async (label) => {
    const { data, error } = await admin.auth.admin.createUser({
      email: `${TEST_EMAIL_PREFIX}${runId}-${label.toLowerCase()}@${TEST_EMAIL_DOMAIN}`,
      password: randomBytes(24).toString("base64url"),
      email_confirm: true,
      user_metadata: { display_name: `Test ${label} ${runId}` },
      app_metadata: { created_by: "radia-server" },
    });
    if (error) throw new Error(`Couldn't create test account ${label}: ${error.message}`);
    createdUserIds.push(data.user.id);
    return { id: data.user.id, label };
  };

  // --- Recording a playback ---------------------------------------------------------
  {
    const { error } = await recordPlayback(loggedOut);
    check("Logged-out visitors can't record a playback", Boolean(error), "it answered");
  }
  {
    const today = brisbaneDay(serverNow());
    const before = await rowsOf(sam);
    const { data, error } = await recordPlayback(sam.client);
    const after = await rowsOf(sam);
    check(
      "A first playback makes today's row (Brisbane's date) with 1 play",
      before.length === 0 && !error && after.length === 1 && after[0].day === today && after[0].plays === 1,
      error?.message ?? JSON.stringify(after),
    );
    check("...and record_playback() returns nothing useful", !error && nothingUseful(data), JSON.stringify(data));
  }
  {
    const today = brisbaneDay(serverNow());
    const { error } = await recordPlayback(sam.client);
    const rows = await rowsOf(sam);
    check("Another playback the same day adds 1 to the same row", !error && rows.length === 1 && rows[0].plays === 2, JSON.stringify(rows));
    const results = await Promise.all([recordPlayback(sam.client), recordPlayback(sam.client)]);
    const plays = await playsOn(sam, today);
    check(
      "Two record_playback() calls at the same moment add 2",
      results.every((result) => !result.error) && plays === 4,
      JSON.stringify({ errors: results.map((result) => result.error?.message), plays }),
    );
  }
  {
    const today = brisbaneDay(serverNow());
    const samBefore = JSON.stringify(await rowsOf(sam));
    const errors = [];
    for (const [, person] of others) errors.push((await recordPlayback(person.client)).error);
    const theirs = await Promise.all(others.map(([, person]) => rowsOf(person)));
    check(
      "Friends', group-mates' and strangers' playbacks go on their own rows, never on Sam's",
      errors.every((error) => !error) &&
        theirs.every((rows) => rows.length === 1 && rows[0].day === today && rows[0].plays === 1) &&
        JSON.stringify(await rowsOf(sam)) === samBefore,
      JSON.stringify({ errors: errors.map((error) => error?.message), theirs }),
    );
  }
  {
    const strangerBefore = JSON.stringify(await rowsOf(stranger));
    await sam.client.rpc("record_playback", { p_user_id: stranger.id });
    await sam.client.rpc("record_playback", { user_id: stranger.id });
    check(
      "record_playback() takes no user id: Sam can't add to the stranger's count",
      JSON.parse(strangerBefore).length === 1 && JSON.stringify(await rowsOf(stranger)) === strangerBefore,
      JSON.stringify(await rowsOf(stranger)),
    );
  }

  // --- The cap of 200 a day ---------------------------------------------------------------
  {
    const today = brisbaneDay(serverNow());
    const { error: setError } = await admin.from("playback_days").update({ plays: 198 }).eq("user_id", sam.id).eq("day", today);
    const first = await recordPlayback(sam.client);
    const second = await recordPlayback(sam.client);
    const atCap = await playsOn(sam, today);
    check(
      "Playbacks count up to 200 in a Brisbane day",
      !setError && !first.error && !second.error && atCap === 200,
      setError?.message ?? JSON.stringify({ plays: atCap }),
    );
    const beyond = [await recordPlayback(sam.client), await recordPlayback(sam.client)];
    const both = await Promise.all([recordPlayback(sam.client), recordPlayback(sam.client)]);
    const after = await playsOn(sam, today);
    check(
      "...and calls beyond 200 are accepted without an error but not counted, even two at once",
      [...beyond, ...both].every((result) => !result.error && nothingUseful(result.data)) && after === 200,
      JSON.stringify({ errors: [...beyond, ...both].map((result) => result.error?.code), plays: after }),
    );
  }

  // --- Reading and writing playback_days directly -------------------------------------------
  {
    const read = async (client) => {
      const { data, error } = await client.from("playback_days").select("user_id").eq("user_id", sam.id);
      return error ? 0 : data.length;
    };
    check("Sam can't read even their own playback_days rows", (await rowsOf(sam)).length > 0 && (await read(sam.client)) === 0);
    for (const [who, person] of others) check(`...nor can ${who}`, (await read(person.client)) === 0);
    check("...nor an admin", (await read(boss.client)) === 0);
    check("...nor a logged-out visitor", (await read(loggedOut)) === 0);
  }
  {
    const samBefore = JSON.stringify(await rowsOf(sam));
    const stranded = { day: "1940-01-01", plays: 5 };
    await sam.client.from("playback_days").insert({ ...stranded, user_id: sam.id });
    for (const [, person] of others) await person.client.from("playback_days").insert({ ...stranded, user_id: sam.id });
    await loggedOut.from("playback_days").insert({ ...stranded, user_id: sam.id });
    check(
      "Nobody can add playback_days rows directly, their own or anyone's",
      JSON.parse(samBefore).length > 0 && JSON.stringify(await rowsOf(sam)) === samBefore,
      JSON.stringify(await rowsOf(sam)),
    );
    await sam.client.from("playback_days").update({ plays: 1 }).eq("user_id", sam.id);
    for (const [, person] of others) await person.client.from("playback_days").update({ plays: 1 }).eq("user_id", sam.id);
    await stranger.client.from("playback_days").update({ plays: 99 }).eq("user_id", stranger.id);
    check(
      "...or change them",
      JSON.stringify(await rowsOf(sam)) === samBefore && (await rowsOf(stranger))[0]?.plays === 1,
    );
    await sam.client.from("playback_days").delete().eq("user_id", sam.id);
    for (const [, person] of others) await person.client.from("playback_days").delete().eq("user_id", sam.id);
    await stranger.client.from("playback_days").delete().eq("user_id", stranger.id);
    check("...or remove them", JSON.stringify(await rowsOf(sam)) === samBefore && (await rowsOf(stranger)).length === 1);
  }

  // --- Refused for everyone but admins ------------------------------------------
  const refusedCallers = [
    ["a stranger", stranger.client],
    ["an admin's friend", friend.client],
    ["an admin's group-mate", mate.client],
    ["a logged-in non-admin", sam.client],
    ["a logged-out visitor", loggedOut],
  ];
  const calls = [
    ["admin_daily_playbacks", { p_from: `${Y}-12-01`, p_to: `${N}-01-02` }],
    ["admin_playback_months", { p_today: `${N}-01-15` }],
  ];
  for (const [name, args] of calls) {
    const answered = [];
    for (const [who, client] of refusedCallers) {
      const { data, error } = await client.rpc(name, args);
      if (error?.code !== "42501") answered.push(`${who}: ${error ? error.code : `answered ${JSON.stringify(data)?.length ?? 0} characters`}`);
    }
    check(`${name}() is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors`, answered.length === 0, answered.join("; "));
    const { error } = await boss.client.rpc(name, args);
    check(`...and ${name}() answers for an admin`, !error, error ? `${error.code} ${error.message}` : undefined);
  }

  // --- Setting up the figures ------------------------------------------------------------
  const gamma = await createWithoutLogin("Gamma");
  const delta = await createWithoutLogin("Delta");
  {
    const { error } = await admin.from("playback_days").insert([
      { user_id: gamma.id, day: `${Y}-12-01`, plays: 4 },
      { user_id: gamma.id, day: `${Y}-12-31`, plays: 3 },
      { user_id: delta.id, day: `${Y}-12-31`, plays: 2 },
      { user_id: gamma.id, day: `${N}-01-01`, plays: 5 },
      { user_id: delta.id, day: `${N}-01-15`, plays: 1 },
      { user_id: gamma.id, day: `${N}-01-31`, plays: 2 },
      { user_id: gamma.id, day: `${N}-02-01`, plays: 7 },
      { user_id: delta.id, day: `${N}-02-10`, plays: 2 },
    ]);
    check("(Setting up the playbacks with the secret key worked)", !error, error?.message);
  }
  const answer = async (name, args) => {
    const { data, error } = await boss.client.rpc(name, args);
    return error ? { error: error.code, message: error.message } : data;
  };
  const daily = (from, to) => answer("admin_daily_playbacks", { p_from: from, p_to: to });
  const months = async (today) => {
    const data = await answer("admin_playback_months", { p_today: today });
    return Array.isArray(data) && data.length === 1 ? data[0] : data;
  };

  // --- admin_daily_playbacks ------------------------------------------------------------
  {
    const rows = await daily(`${Y}-12-30`, `${N}-01-02`);
    check(
      "admin_daily_playbacks() gives every day in order with its plays, and zeros for days with none",
      isDeepStrictEqual(rows, [
        { day: `${Y}-12-30`, plays: 0 },
        { day: `${Y}-12-31`, plays: 5 },
        { day: `${N}-01-01`, plays: 5 },
        { day: `${N}-01-02`, plays: 0 },
      ]),
      JSON.stringify(rows),
    );
  }
  {
    const rows = await daily(`${Y}-12-31`, `${Y}-12-31`);
    check("...one row for a one-day range", isDeepStrictEqual(rows, [{ day: `${Y}-12-31`, plays: 5 }]), JSON.stringify(rows));
  }
  {
    // Nobody else has playbacks before this run's December, so the first playback day is Gamma's 1 December.
    const rows = await daily(null, `${N}-01-02`);
    check(
      "...with no start date, it starts from the first day with a playback",
      Array.isArray(rows) && rows.length === 33 && isDeepStrictEqual(rows[0], { day: `${Y}-12-01`, plays: 4 }) &&
        isDeepStrictEqual(rows[1], { day: `${Y}-12-02`, plays: 0 }) && isDeepStrictEqual(rows.at(-1), { day: `${N}-01-02`, plays: 0 }) &&
        rows.reduce((sum, row) => sum + row.plays, 0) === 14,
      Array.isArray(rows) ? JSON.stringify({ rows: rows.length, first: rows[0], last: rows.at(-1) }) : JSON.stringify(rows),
    );
  }
  {
    const rows = await daily(null, "1900-01-01");
    check(
      "...and from the end date when that's before the first playback day (a single zero day)",
      isDeepStrictEqual(rows, [{ day: "1900-01-01", plays: 0 }]),
      JSON.stringify(rows),
    );
  }
  {
    const today = brisbaneDay(serverNow());
    const rows = await daily(today, today);
    const { data: stored } = await admin.from("playback_days").select("plays").eq("day", today);
    const expected = (stored ?? []).reduce((sum, row) => sum + row.plays, 0);
    check(
      "...and today's row counts everyone's playbacks today (Sam's 200 among them)",
      Array.isArray(rows) && rows.length === 1 && rows[0].day === today && rows[0].plays === expected && expected >= 203,
      JSON.stringify({ rows, expected }),
    );
  }

  // --- admin_playback_months --------------------------------------------------------------
  {
    const row = await months(`${N}-01-15`);
    check(
      "admin_playback_months() gives one row: this calendar month so far, and the whole of last month",
      Boolean(row) && !row.error && Object.keys(row).sort().join() === "last_month,this_month" && row.this_month === 6 && row.last_month === 9,
      JSON.stringify(row),
    );
  }
  {
    const cases = [
      ["the first day of a month (and January, so last month is December of the year before)", `${N}-01-01`, { this_month: 5, last_month: 9 }],
      ["the middle of a month, leaving out the rest of it", `${Y}-12-15`, { this_month: 4, last_month: 0 }],
      ["the last day of a month, which counts that day", `${Y}-12-31`, { this_month: 9, last_month: 0 }],
      ["February, with all of January (its last day included) as last month", `${N}-02-20`, { this_month: 9, last_month: 8 }],
      ["a month with no playbacks after one with some", `${N}-03-05`, { this_month: 0, last_month: 9 }],
      ["months with no playbacks at all", "1900-06-15", { this_month: 0, last_month: 0 }],
    ];
    for (const [label, today, expected] of cases) {
      const row = await months(today);
      check(`...right for ${label}`, isDeepStrictEqual(row, expected), JSON.stringify({ today, row }));
    }
  }

  // --- admin_users -------------------------------------------------------------------------
  {
    const { data, error } = await boss.client.rpc("admin_users");
    const list = Array.isArray(data) ? data : [];
    const find = (person) => list.find((entry) => entry.user_id === person.id);
    check(
      "admin_users() has each person's playbacks, all time",
      !error && find(gamma)?.playbacks === 21 && find(delta)?.playbacks === 5 && find(sam)?.playbacks === 200,
      error?.message ?? JSON.stringify({ gamma: find(gamma)?.playbacks, delta: find(delta)?.playbacks, sam: find(sam)?.playbacks }),
    );
    check("...and 0 for someone who has never played a preview", find(late)?.playbacks === 0, JSON.stringify(find(late)?.playbacks));
  }

  // --- A deleted account's playbacks disappear --------------------------------------------------
  {
    const before = (await rowsOf(delta)).length;
    await deletePerson(delta);
    const after = (await rowsOf(delta)).length;
    check("Deleting an account deletes its playback_days rows", before === 3 && after === 0, JSON.stringify({ before, after }));
    const { data } = await boss.client.rpc("admin_users");
    const list = Array.isArray(data) ? data : [];
    const day = await daily(`${Y}-12-31`, `${Y}-12-31`);
    const month = await months(`${N}-01-15`);
    check(
      "...and takes them out of admin_users(), the daily playbacks and the month totals",
      list.length > 0 && !list.some((entry) => entry.user_id === delta.id) &&
        isDeepStrictEqual(day, [{ day: `${Y}-12-31`, plays: 3 }]) &&
        isDeepStrictEqual(month, { this_month: 5, last_month: 7 }),
      JSON.stringify({ day, month }),
    );
  }
}

// Spotify opens: spotify_open_days (one row per person per Brisbane date,
// with an open count), record_spotify_open() (a tap on a post's "Open in
// Spotify"), and the admin-only functions behind the Overview's Spotify opens
// chart and card (admin_daily_spotify_opens, admin_spotify_open_months) and
// the Users table's "Spotify opens" column (admin_users). Nobody reads or
// writes spotify_open_days directly, their own rows included, and nothing
// about which song or post was opened is stored. To keep logins down, no new
// account logs in: it reuses whoCanSeeWhat()'s Sam, friend, group-mate and
// stranger, and adminFigures()'s Boss (an admin, whose friend and group-mate
// are whoCanSeeWhat()'s) and Late (never opened Spotify). Two more accounts
// are made with the secret key and never log in: Epsilon and Zeta (deleted
// part-way through), whose opens are filled in with the secret key in
// December of a year chosen from this run's id (1950 to 1989) and the
// January and February after, so nobody else's fall in those months.
async function spotifyOpens({ sam, friend, groupMate: mate, stranger }, { boss, late }) {
  console.log("\nSpotify opens");
  const TABLE = "spotify_open_days";
  const HOUR = 60 * 60 * 1000;
  // A Brisbane calendar date (UTC+10, no daylight saving), e.g. "2026-12-06".
  const brisbaneDay = (time) => new Date(time + 10 * HOUR).toISOString().slice(0, 10);
  const Y = oldYear(1950, 40);
  const N = Y + 1;
  const others = [
    ["a friend", friend],
    ["a group-mate", mate],
    ["a stranger", stranger],
  ];

  // What's really stored, read as the server (ignoring the rules).
  const opensOn = async (person, day) => {
    const { data } = await admin.from(TABLE).select("opens").eq("user_id", person.id).eq("day", day).maybeSingle();
    return data?.opens ?? 0;
  };
  const rowsOf = async (person) => {
    const { data } = await admin.from(TABLE).select("day, opens").eq("user_id", person.id).order("day");
    return data ?? [];
  };
  const playbackRowsOf = async (person) => {
    const { data } = await admin.from("playback_days").select("day, plays").eq("user_id", person.id).order("day");
    return data ?? [];
  };
  const listensBy = async (person) => {
    const { count } = await admin.from("post_listens").select("pick_id", { count: "exact", head: true }).eq("user_id", person.id);
    return count ?? 0;
  };
  const recordOpen = (client) => client.rpc("record_spotify_open");
  const nothingUseful = (data) => data === null || data === undefined || data === "";

  // An account made with the secret key that never logs in.
  const createWithoutLogin = async (label) => {
    const { data, error } = await admin.auth.admin.createUser({
      email: `${TEST_EMAIL_PREFIX}${runId}-${label.toLowerCase()}@${TEST_EMAIL_DOMAIN}`,
      password: randomBytes(24).toString("base64url"),
      email_confirm: true,
      user_metadata: { display_name: `Test ${label} ${runId}` },
      app_metadata: { created_by: "radia-server" },
    });
    if (error) throw new Error(`Couldn't create test account ${label}: ${error.message}`);
    createdUserIds.push(data.user.id);
    return { id: data.user.id, label };
  };

  // --- Recording a Spotify open ---------------------------------------------------------
  {
    const { error } = await recordOpen(loggedOut);
    check("Logged-out visitors can't record a Spotify open", Boolean(error), "it answered");
  }
  const samsPlaybacks = JSON.stringify(await playbackRowsOf(sam));
  const samsListens = await listensBy(sam);
  {
    const today = brisbaneDay(serverNow());
    const before = await rowsOf(sam);
    const { data, error } = await recordOpen(sam.client);
    const after = await rowsOf(sam);
    check(
      "A first Spotify open makes today's row (Brisbane's date) with 1 open",
      before.length === 0 && !error && after.length === 1 && after[0].day === today && after[0].opens === 1,
      error?.message ?? JSON.stringify(after),
    );
    check("...and record_spotify_open() returns nothing", !error && nothingUseful(data), error?.message ?? JSON.stringify(data));
  }
  {
    const today = brisbaneDay(serverNow());
    const { error } = await recordOpen(sam.client);
    const rows = await rowsOf(sam);
    check(
      "Another Spotify open the same day adds 1 to the same row",
      !error && rows.length === 1 && rows[0].opens === 2,
      error?.message ?? JSON.stringify(rows),
    );
    const results = await Promise.all([recordOpen(sam.client), recordOpen(sam.client)]);
    const opens = await opensOn(sam, today);
    check(
      "Two record_spotify_open() calls at the same moment add 2",
      results.every((result) => !result.error) && opens === 4,
      JSON.stringify({ errors: results.map((result) => result.error?.message), opens }),
    );
  }
  {
    const playbacksNow = JSON.stringify(await playbackRowsOf(sam));
    const listensNow = await listensBy(sam);
    check(
      "Recording Spotify opens doesn't record a playback or a post listen",
      (await rowsOf(sam)).length === 1 && playbacksNow === samsPlaybacks && listensNow === samsListens,
      JSON.stringify({ playbacksBefore: samsPlaybacks, playbacksNow, listensBefore: samsListens, listensNow }),
    );
  }
  {
    // A playback (by the friend, who hasn't opened Spotify yet) adds no Spotify open.
    const before = await rowsOf(friend);
    const { error } = await friend.client.rpc("record_playback");
    const after = await rowsOf(friend);
    check(
      "...and recording a playback doesn't record a Spotify open",
      !error && before.length === 0 && after.length === 0,
      error?.message ?? JSON.stringify({ before, after }),
    );
  }
  {
    const today = brisbaneDay(serverNow());
    const samBefore = JSON.stringify(await rowsOf(sam));
    const errors = [];
    for (const [, person] of others) errors.push((await recordOpen(person.client)).error);
    const theirs = await Promise.all(others.map(([, person]) => rowsOf(person)));
    check(
      "Friends', group-mates' and strangers' Spotify opens go on their own rows, never on Sam's",
      errors.every((error) => !error) &&
        theirs.every((rows) => rows.length === 1 && rows[0].day === today && rows[0].opens === 1) &&
        JSON.parse(samBefore).length === 1 &&
        JSON.stringify(await rowsOf(sam)) === samBefore,
      JSON.stringify({ errors: errors.map((error) => error?.message), theirs }),
    );
  }
  {
    const strangerBefore = JSON.stringify(await rowsOf(stranger));
    await sam.client.rpc("record_spotify_open", { p_user_id: stranger.id });
    await sam.client.rpc("record_spotify_open", { user_id: stranger.id });
    check(
      "record_spotify_open() takes no user id: Sam can't add to the stranger's count",
      JSON.parse(strangerBefore).length === 1 && JSON.stringify(await rowsOf(stranger)) === strangerBefore,
      JSON.stringify(await rowsOf(stranger)),
    );
  }
  {
    const { data } = await admin.from(TABLE).select("*").eq("user_id", sam.id).limit(1);
    const columns = data?.[0] ? Object.keys(data[0]).sort().join() : null;
    check(
      "spotify_open_days keeps only the person, the date and the count (nothing about the song or post)",
      columns === "day,opens,user_id",
      JSON.stringify(columns),
    );
  }

  // --- The cap of 200 a day ---------------------------------------------------------------
  {
    const today = brisbaneDay(serverNow());
    const { error: setError } = await admin.from(TABLE).update({ opens: 198 }).eq("user_id", sam.id).eq("day", today);
    const first = await recordOpen(sam.client);
    const second = await recordOpen(sam.client);
    const atCap = await opensOn(sam, today);
    check(
      "Spotify opens count up to 200 in a Brisbane day",
      !setError && !first.error && !second.error && atCap === 200,
      setError?.message ?? JSON.stringify({ opens: atCap }),
    );
    const beyond = [await recordOpen(sam.client), await recordOpen(sam.client)];
    const both = await Promise.all([recordOpen(sam.client), recordOpen(sam.client)]);
    const after = await opensOn(sam, today);
    check(
      "...and calls beyond 200 are accepted without an error but not counted, even two at once",
      [...beyond, ...both].every((result) => !result.error && nothingUseful(result.data)) && after === 200,
      JSON.stringify({ errors: [...beyond, ...both].map((result) => result.error?.code), opens: after }),
    );
  }

  // --- Reading and writing spotify_open_days directly -------------------------------------------
  {
    const read = async (client) => {
      const { data, error } = await client.from(TABLE).select("user_id").eq("user_id", sam.id);
      return error ? 0 : data.length;
    };
    check("Sam can't read even their own spotify_open_days rows", (await rowsOf(sam)).length > 0 && (await read(sam.client)) === 0);
    for (const [who, person] of others) check(`...nor can ${who}`, (await read(person.client)) === 0);
    check("...nor an admin", (await read(boss.client)) === 0);
    check("...nor a logged-out visitor", (await read(loggedOut)) === 0);
  }
  {
    const samBefore = JSON.stringify(await rowsOf(sam));
    const stranded = { day: "1940-01-01", opens: 5 };
    await sam.client.from(TABLE).insert({ ...stranded, user_id: sam.id });
    for (const [, person] of others) await person.client.from(TABLE).insert({ ...stranded, user_id: sam.id });
    await loggedOut.from(TABLE).insert({ ...stranded, user_id: sam.id });
    check(
      "Nobody can add spotify_open_days rows directly, their own or anyone's",
      JSON.parse(samBefore).length > 0 && JSON.stringify(await rowsOf(sam)) === samBefore,
      JSON.stringify(await rowsOf(sam)),
    );
    await sam.client.from(TABLE).update({ opens: 1 }).eq("user_id", sam.id);
    for (const [, person] of others) await person.client.from(TABLE).update({ opens: 1 }).eq("user_id", sam.id);
    await stranger.client.from(TABLE).update({ opens: 99 }).eq("user_id", stranger.id);
    await loggedOut.from(TABLE).update({ opens: 1 }).eq("user_id", sam.id);
    check(
      "...or change them",
      JSON.parse(samBefore).length > 0 && JSON.stringify(await rowsOf(sam)) === samBefore && (await rowsOf(stranger))[0]?.opens === 1,
    );
    await sam.client.from(TABLE).delete().eq("user_id", sam.id);
    for (const [, person] of others) await person.client.from(TABLE).delete().eq("user_id", sam.id);
    await stranger.client.from(TABLE).delete().eq("user_id", stranger.id);
    await loggedOut.from(TABLE).delete().eq("user_id", sam.id);
    check(
      "...or remove them",
      JSON.parse(samBefore).length > 0 && JSON.stringify(await rowsOf(sam)) === samBefore && (await rowsOf(stranger)).length === 1,
    );
  }

  // --- Refused for everyone but admins ------------------------------------------
  const refusedCallers = [
    ["a stranger", stranger.client],
    ["an admin's friend", friend.client],
    ["an admin's group-mate", mate.client],
    ["a logged-in non-admin", sam.client],
    ["a logged-out visitor", loggedOut],
  ];
  const calls = [
    ["admin_daily_spotify_opens", { p_from: `${Y}-12-01`, p_to: `${N}-01-02` }],
    ["admin_spotify_open_months", { p_today: `${N}-01-15` }],
  ];
  for (const [name, args] of calls) {
    const answered = [];
    for (const [who, client] of refusedCallers) {
      const { data, error } = await client.rpc(name, args);
      if (error?.code !== "42501") answered.push(`${who}: ${error ? error.code : `answered ${JSON.stringify(data)?.length ?? 0} characters`}`);
    }
    check(`${name}() is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors`, answered.length === 0, answered.join("; "));
    const { error } = await boss.client.rpc(name, args);
    check(`...and ${name}() answers for an admin`, !error, error ? `${error.code} ${error.message}` : undefined);
  }

  // --- Setting up the figures ------------------------------------------------------------
  const epsilon = await createWithoutLogin("Epsilon");
  const zeta = await createWithoutLogin("Zeta");
  {
    const { error } = await admin.from(TABLE).insert([
      { user_id: epsilon.id, day: `${Y}-12-01`, opens: 3 },
      { user_id: epsilon.id, day: `${Y}-12-31`, opens: 2 },
      { user_id: zeta.id, day: `${Y}-12-31`, opens: 5 },
      { user_id: epsilon.id, day: `${N}-01-01`, opens: 4 },
      { user_id: zeta.id, day: `${N}-01-15`, opens: 2 },
      { user_id: epsilon.id, day: `${N}-01-31`, opens: 1 },
      { user_id: epsilon.id, day: `${N}-02-01`, opens: 6 },
      { user_id: zeta.id, day: `${N}-02-10`, opens: 1 },
    ]);
    check("(Setting up the Spotify opens with the secret key worked)", !error, error?.message);
  }
  const answer = async (name, args) => {
    const { data, error } = await boss.client.rpc(name, args);
    return error ? { error: error.code, message: error.message } : data;
  };
  const daily = (from, to) => answer("admin_daily_spotify_opens", { p_from: from, p_to: to });
  const months = async (today) => {
    const data = await answer("admin_spotify_open_months", { p_today: today });
    return Array.isArray(data) && data.length === 1 ? data[0] : data;
  };

  // --- admin_daily_spotify_opens ------------------------------------------------------------
  {
    const rows = await daily(`${Y}-12-30`, `${N}-01-02`);
    check(
      "admin_daily_spotify_opens() gives every day in order with its opens, and zeros for days with none",
      isDeepStrictEqual(rows, [
        { day: `${Y}-12-30`, opens: 0 },
        { day: `${Y}-12-31`, opens: 7 },
        { day: `${N}-01-01`, opens: 4 },
        { day: `${N}-01-02`, opens: 0 },
      ]),
      JSON.stringify(rows),
    );
  }
  {
    const rows = await daily(`${Y}-12-31`, `${Y}-12-31`);
    check("...one row for a one-day range", isDeepStrictEqual(rows, [{ day: `${Y}-12-31`, opens: 7 }]), JSON.stringify(rows));
  }
  {
    // Nobody else has Spotify opens before this run's December, so the first day with an open is Epsilon's 1 December.
    const rows = await daily(null, `${N}-01-02`);
    check(
      "...with no start date, it starts from the first day with a Spotify open",
      Array.isArray(rows) && rows.length === 33 && isDeepStrictEqual(rows[0], { day: `${Y}-12-01`, opens: 3 }) &&
        isDeepStrictEqual(rows[1], { day: `${Y}-12-02`, opens: 0 }) && isDeepStrictEqual(rows.at(-1), { day: `${N}-01-02`, opens: 0 }) &&
        rows.reduce((sum, row) => sum + row.opens, 0) === 14,
      Array.isArray(rows) ? JSON.stringify({ rows: rows.length, first: rows[0], last: rows.at(-1) }) : JSON.stringify(rows),
    );
  }
  {
    const rows = await daily(null, "1900-01-01");
    check(
      "...and from the end date when that's before the first day with an open (a single zero day)",
      isDeepStrictEqual(rows, [{ day: "1900-01-01", opens: 0 }]),
      JSON.stringify(rows),
    );
  }
  {
    const today = brisbaneDay(serverNow());
    const rows = await daily(today, today);
    const { data: stored } = await admin.from(TABLE).select("opens").eq("day", today);
    const expected = (stored ?? []).reduce((sum, row) => sum + row.opens, 0);
    check(
      "...and today's row counts everyone's Spotify opens today (Sam's 200 among them)",
      Array.isArray(rows) && rows.length === 1 && rows[0].day === today && rows[0].opens === expected && expected >= 203,
      JSON.stringify({ rows, expected }),
    );
  }

  // --- admin_spotify_open_months --------------------------------------------------------------
  {
    const row = await months(`${N}-01-15`);
    check(
      "admin_spotify_open_months() gives one row: this calendar month so far, and the whole of last month",
      Boolean(row) && !row.error && Object.keys(row).sort().join() === "last_month,this_month" && row.this_month === 6 && row.last_month === 10,
      JSON.stringify(row),
    );
  }
  {
    const cases = [
      ["the first day of a month (and January, so last month is December of the year before)", `${N}-01-01`, { this_month: 4, last_month: 10 }],
      ["the middle of a month, leaving out the rest of it", `${Y}-12-15`, { this_month: 3, last_month: 0 }],
      ["the last day of a month, which counts that day", `${Y}-12-31`, { this_month: 10, last_month: 0 }],
      ["February, with all of January (its last day included) as last month", `${N}-02-20`, { this_month: 7, last_month: 7 }],
      ["a month with no Spotify opens after one with some", `${N}-03-05`, { this_month: 0, last_month: 7 }],
      ["months with no Spotify opens at all", "1900-06-15", { this_month: 0, last_month: 0 }],
    ];
    for (const [label, today, expected] of cases) {
      const row = await months(today);
      check(`...right for ${label}`, isDeepStrictEqual(row, expected), JSON.stringify({ today, row }));
    }
  }

  // --- admin_users -------------------------------------------------------------------------
  {
    const { data, error } = await boss.client.rpc("admin_users");
    const list = Array.isArray(data) ? data : [];
    const find = (person) => list.find((entry) => entry.user_id === person.id);
    check(
      "admin_users() has each person's Spotify opens, all time",
      !error && find(epsilon)?.spotify_opens === 16 && find(zeta)?.spotify_opens === 8 && find(sam)?.spotify_opens === 200,
      error?.message ??
        JSON.stringify({ epsilon: find(epsilon)?.spotify_opens, zeta: find(zeta)?.spotify_opens, sam: find(sam)?.spotify_opens }),
    );
    check(
      "...and 0 for someone who has never opened Spotify",
      find(late)?.spotify_opens === 0,
      JSON.stringify(find(late)?.spotify_opens),
    );
    check(
      "...alongside their playbacks, kept apart (Epsilon has opens but no playbacks; Sam has 200 of each)",
      find(epsilon)?.playbacks === 0 && find(epsilon)?.spotify_opens === 16 && find(sam)?.playbacks === 200 && find(sam)?.spotify_opens === 200,
      JSON.stringify({ epsilon: find(epsilon) && { playbacks: find(epsilon).playbacks, opens: find(epsilon).spotify_opens } }),
    );
  }

  // --- A deleted account's Spotify opens disappear --------------------------------------------------
  {
    const before = (await rowsOf(zeta)).length;
    await deletePerson(zeta);
    const after = (await rowsOf(zeta)).length;
    check("Deleting an account deletes its spotify_open_days rows", before === 3 && after === 0, JSON.stringify({ before, after }));
    const { data } = await boss.client.rpc("admin_users");
    const list = Array.isArray(data) ? data : [];
    const day = await daily(`${Y}-12-31`, `${Y}-12-31`);
    const month = await months(`${N}-01-15`);
    check(
      "...and takes them out of admin_users(), the daily Spotify opens and the month totals",
      list.length > 0 && !list.some((entry) => entry.user_id === zeta.id) &&
        isDeepStrictEqual(day, [{ day: `${Y}-12-31`, opens: 2 }]) &&
        isDeepStrictEqual(month, { this_month: 4, last_month: 5 }),
      JSON.stringify({ day, month }),
    );
  }
}

// Friends via suggestions: suggestion_friend_requests (one row per asker and
// person asked: requested_at, and accepted_at once they became friends while
// that request waited), request_friend_from_suggestion(p_person_id) ("Add
// friend" on a "People you might know" row: exactly send_friend_request, and
// a record of it), and the admin-only functions behind the Overview's
// "Friends via suggestions" card and chart (admin_daily_suggestion_friends,
// admin_suggestion_friend_totals). Nobody reads or writes the table
// directly, their own rows included. Four new accounts log in: Pat (who asks
// from suggestions), Quinn (accepts), Rory (asks Pat back) and Wren
// (declines). The rest are made with the secret key and never log in. The
// figures are filled in with the secret key in December of a year chosen
// from this run's id (1950 to 1989) and the January after, so nobody else's
// fall on those days.
async function suggestionFriends({ sam, friend, groupMate: mate, stranger }, { boss }) {
  console.log("\nFriends via suggestions");
  const TABLE = "suggestion_friend_requests";
  const MINUTE = 60 * 1000;
  const NOT_THERE = ["PGRST202", "PGRST204", "PGRST205", "42P01", "42703", "42883"];
  const refused = (error) => Boolean(error) && !NOT_THERE.includes(error.code);
  const Y = oldYear(1950, 40);
  const N = Y + 1;

  const pat = await createTestPerson("SfrPat");
  const quinn = await createTestPerson("SfrQuinn");
  const rory = await createTestPerson("SfrRory");
  const wren = await createTestPerson("SfrWren");
  const vale = await createTestPerson("SfrVale", { logIn: false });
  const yael = await createTestPerson("SfrYael", { logIn: false });
  const zed = await createTestPerson("SfrZed", { logIn: false });
  const unconfirmed = await createGooglePerson("SfrGoogle", `Sfr Google ${runId}`, { logIn: false });

  const fromSuggestion = (asker, person) => asker.client.rpc("request_friend_from_suggestion", { p_person_id: person.id });
  const ordinary = (asker, person) => asker.client.rpc("send_friend_request", { p_person_id: person.id });
  // What's stored, read as the server (ignoring the rules).
  const recordsBetween = async (asker, person) => {
    const { data, error } = await admin
      .from(TABLE)
      .select("user_id, suggested_id, requested_at, accepted_at")
      .eq("user_id", asker.id)
      .eq("suggested_id", person.id);
    return error ? { error: error.message } : data;
  };
  const recordsInvolving = async (person) => {
    const { data, error } = await admin.from(TABLE).select("user_id, suggested_id").or(`user_id.eq.${person.id},suggested_id.eq.${person.id}`);
    return error ? { error: error.message } : data;
  };
  const oneRecord = (rows) => (Array.isArray(rows) && rows.length === 1 ? rows[0] : null);
  const isNow = (stamp) => typeof stamp === "string" && Math.abs(Date.parse(stamp) - serverNow()) < 2 * MINUTE;
  const requestWaiting = async (from, to) => {
    const { data } = await admin.from("friend_requests").select("from_id").eq("from_id", from.id).eq("to_id", to.id);
    return (data ?? []).length === 1;
  };

  // --- Asking from a suggestion ---------------------------------------------------------
  {
    const { data, error } = await loggedOut.rpc("request_friend_from_suggestion", { p_person_id: quinn.id });
    const rows = await recordsInvolving(quinn);
    check(
      "Logged-out visitors can't call request_friend_from_suggestion, and nothing is recorded",
      refused(error) && Array.isArray(rows) && rows.length === 0,
      error ? `${error.code} ${error.message}` : `it answered ${JSON.stringify(data)}`,
    );
  }
  {
    const { data, error } = await fromSuggestion(pat, quinn);
    check(
      "request_friend_from_suggestion sends the request as send_friend_request does, answering \"sent\"",
      !error && data === "sent" && (await requestWaiting(pat, quinn)),
      error ? `${error.code} ${error.message}` : JSON.stringify(data),
    );
    const record = oneRecord(await recordsBetween(pat, quinn));
    check(
      "...and records it: the caller as the asker, the person asked, when, and not yet accepted",
      Boolean(record) && record.user_id === pat.id && record.suggested_id === quinn.id && isNow(record.requested_at) && record.accepted_at === null,
      JSON.stringify(await recordsBetween(pat, quinn)),
    );
  }
  {
    const { data: firstRows } = await admin.from(TABLE).select("*").eq("user_id", pat.id).limit(1);
    const columns = firstRows?.[0] ? Object.keys(firstRows[0]).sort().join() : null;
    check(
      "suggestion_friend_requests keeps only who asked whom, when it was sent and when it was accepted",
      columns === "accepted_at,requested_at,suggested_id,user_id",
      JSON.stringify(columns),
    );
  }
  {
    const before = oneRecord(await recordsBetween(pat, quinn));
    const { data, error } = await fromSuggestion(pat, quinn);
    const after = await recordsBetween(pat, quinn);
    check(
      "Asking the same person again from a suggestion answers \"sent\" as before, and records nothing new",
      Boolean(before) && !error && data === "sent" && isDeepStrictEqual(after, [before]),
      JSON.stringify({ data, error: error?.code, after }),
    );
  }
  {
    const { data, error } = await quinn.client.rpc("accept_friend_request", { p_person_id: pat.id });
    const record = oneRecord(await recordsBetween(pat, quinn));
    check(
      "When the person asked accepts, the record is marked accepted, with the time",
      !error && data === "friend" && (await areFriends(pat.id, quinn.id)) && Boolean(record) && isNow(record.accepted_at),
      JSON.stringify({ data, error: error?.code, record }),
    );
  }
  {
    const viaSuggestion = await fromSuggestion(pat, quinn);
    const viaOrdinary = await ordinary(pat, quinn);
    const rows = await recordsBetween(pat, quinn);
    check(
      "Asking an existing friend answers \"friend\", the same as send_friend_request, and adds no record",
      !viaSuggestion.error && viaSuggestion.data === "friend" && !viaOrdinary.error && viaOrdinary.data === "friend" &&
        Array.isArray(rows) && rows.length === 1,
      JSON.stringify({ viaSuggestion, viaOrdinary, rows }),
    );
  }
  {
    const { data, error } = await fromSuggestion(pat, rory);
    const { data: back, error: backError } = await ordinary(rory, pat);
    const record = oneRecord(await recordsBetween(pat, rory));
    check(
      "When the person asked asks back instead (becoming friends another way), the record is marked accepted",
      !error && data === "sent" && !backError && back === "friend" && (await areFriends(pat.id, rory.id)) &&
        Boolean(record) && isNow(record.requested_at) && isNow(record.accepted_at),
      JSON.stringify({ data, back, backError: backError?.code, record }),
    );
    const rorys = await recordsBetween(rory, pat);
    check(
      "...and Rory's ordinary send_friend_request records nothing for Rory",
      Array.isArray(rorys) && rorys.length === 0,
      JSON.stringify(rorys),
    );
  }
  {
    // Vale had already asked Pat, so Pat's tap makes them friends straight away.
    const { error: setError } = await admin.from("friend_requests").insert({ from_id: vale.id, to_id: pat.id });
    const { data, error } = await fromSuggestion(pat, vale);
    const record = oneRecord(await recordsBetween(pat, vale));
    check(
      "Asking someone who'd already asked you makes you friends, answering \"friend\" as send_friend_request does",
      !setError && !error && data === "friend" && (await areFriends(pat.id, vale.id)) && !(await requestWaiting(vale, pat)),
      setError?.message ?? (error ? `${error.code} ${error.message}` : JSON.stringify(data)),
    );
    check(
      "...and is recorded as both sent and accepted, at that moment",
      Boolean(record) && isNow(record.requested_at) && Boolean(record.accepted_at) && Date.parse(record.requested_at) === Date.parse(record.accepted_at),
      JSON.stringify(await recordsBetween(pat, vale)),
    );
  }
  {
    const { data, error } = await fromSuggestion(pat, yael);
    const before = oneRecord(await recordsBetween(pat, yael));
    const { error: cancelError } = await pat.client.rpc("cancel_friend_request", { p_person_id: yael.id });
    const afterCancel = await recordsBetween(pat, yael);
    check(
      "Cancelling a request made from a suggestion leaves its record as it was, never accepted",
      !error && data === "sent" && !cancelError && !(await requestWaiting(pat, yael)) && Boolean(before) &&
        before.accepted_at === null && isDeepStrictEqual(afterCancel, [before]),
      JSON.stringify({ data, error: error?.code, cancelError: cancelError?.code, afterCancel }),
    );
    const again = await fromSuggestion(pat, yael);
    const afterAgain = await recordsBetween(pat, yael);
    check(
      "Asking again from a suggestion after cancelling sends a new request but keeps the first record unchanged",
      !again.error && again.data === "sent" && (await requestWaiting(pat, yael)) && Boolean(before) && isDeepStrictEqual(afterAgain, [before]),
      JSON.stringify({ again, afterAgain }),
    );
    const viaOrdinary = await ordinary(pat, yael);
    check(
      "...and a request already waiting answers \"sent\" from both functions",
      !viaOrdinary.error && viaOrdinary.data === "sent" && isDeepStrictEqual(await recordsBetween(pat, yael), [before]),
      JSON.stringify(viaOrdinary),
    );
  }
  {
    const { data, error } = await fromSuggestion(pat, wren);
    const { error: declineError } = await wren.client.rpc("decline_friend_request", { p_person_id: pat.id });
    const afterDecline = oneRecord(await recordsBetween(pat, wren));
    check(
      "Declining a request made from a suggestion leaves it unaccepted",
      !error && data === "sent" && !declineError && Boolean(afterDecline) && afterDecline.accepted_at === null,
      JSON.stringify({ data, error: error?.code, declineError: declineError?.code, afterDecline }),
    );
    // Later they become friends with Pat's code: the declined request was never accepted.
    const { data: added } = await addFriend(wren, pat.code);
    const later = await recordsBetween(pat, wren);
    check(
      "...and it stays unaccepted when they become friends later another way (it wasn't waiting any more)",
      (await areFriends(pat.id, wren.id)) && Boolean(afterDecline) && isDeepStrictEqual(later, [afterDecline]),
      JSON.stringify({ added, later }),
    );
  }
  {
    const { data, error } = await ordinary(pat, zed);
    const rows = await recordsInvolving(zed);
    check(
      "An ordinary send_friend_request (search, profiles) records nothing",
      !error && data === "sent" && Array.isArray(rows) && rows.length === 0,
      JSON.stringify({ data, error: error?.code, rows }),
    );
  }
  {
    const viaSuggestion = await fromSuggestion(pat, pat);
    const viaOrdinary = await ordinary(pat, pat);
    check(
      "Asking yourself from a suggestion is refused, as send_friend_request refuses it, and nothing is recorded",
      Boolean(viaSuggestion.error) && viaSuggestion.error.code === viaOrdinary.error?.code && !NOT_THERE.includes(viaSuggestion.error.code) &&
        isDeepStrictEqual(await recordsBetween(pat, pat), []),
      JSON.stringify({ viaSuggestion: viaSuggestion.error?.code, viaOrdinary: viaOrdinary.error?.code }),
    );
  }
  {
    const nobody = { id: "00000000-0000-4000-8000-0000000000aa" };
    const viaSuggestion = await fromSuggestion(pat, nobody);
    const viaOrdinary = await ordinary(pat, nobody);
    check(
      "Asking an unknown id from a suggestion is refused as send_friend_request refuses it, and nothing is recorded",
      Boolean(viaSuggestion.error) && viaSuggestion.error.code === viaOrdinary.error?.code && !NOT_THERE.includes(viaSuggestion.error.code) &&
        isDeepStrictEqual(await recordsBetween(pat, nobody), []),
      JSON.stringify({ viaSuggestion: viaSuggestion.error?.code, viaOrdinary: viaOrdinary.error?.code }),
    );
  }
  {
    const viaSuggestion = await fromSuggestion(pat, unconfirmed);
    const viaOrdinary = await ordinary(pat, unconfirmed);
    check(
      "Asking someone who hasn't confirmed their name is refused as send_friend_request refuses it, and nothing is recorded",
      Boolean(viaSuggestion.error) && viaSuggestion.error.code === viaOrdinary.error?.code && !NOT_THERE.includes(viaSuggestion.error.code) &&
        isDeepStrictEqual(await recordsInvolving(unconfirmed), []),
      JSON.stringify({ viaSuggestion: viaSuggestion.error?.code, viaOrdinary: viaOrdinary.error?.code }),
    );
  }
  {
    // There's no way to name a different asker: the extra argument doesn't fit the function.
    await pat.client.rpc("request_friend_from_suggestion", { p_person_id: zed.id, p_user_id: stranger.id });
    await pat.client.rpc("request_friend_from_suggestion", { p_person_id: zed.id, user_id: stranger.id });
    const strangers = await recordsInvolving(stranger);
    const all = await admin.from(TABLE).select("user_id").in("suggested_id", [quinn.id, rory.id, vale.id, yael.id, wren.id]);
    check(
      "Records are only ever made with the caller as the asker",
      Array.isArray(strangers) && strangers.length === 0 && !all.error && all.data.length === 5 && all.data.every((row) => row.user_id === pat.id),
      JSON.stringify({ strangers, all: all.data ?? all.error?.message }),
    );
  }

  // --- Reading and writing the table directly ---------------------------------------------
  {
    const read = async (client) => {
      const { data, error } = await client.from(TABLE).select("user_id").eq("user_id", pat.id);
      return error ? 0 : data.length;
    };
    const stored = await recordsInvolving(pat);
    check("Pat can't read even their own suggestion_friend_requests rows", Array.isArray(stored) && stored.length > 0 && (await read(pat.client)) === 0);
    for (const [who, client] of [
      ["the person they asked", quinn.client],
      ["a friend", friend.client],
      ["a group-mate", mate.client],
      ["a stranger", stranger.client],
      ["an admin", boss.client],
      ["a logged-out visitor", loggedOut],
    ]) {
      check(`...nor can ${who}`, (await read(client)) === 0);
    }
  }
  {
    const before = JSON.stringify(await recordsBetween(pat, quinn));
    const made = new Date(serverNow()).toISOString();
    await pat.client.from(TABLE).insert({ user_id: pat.id, suggested_id: zed.id, requested_at: made });
    await stranger.client.from(TABLE).insert({ user_id: stranger.id, suggested_id: zed.id, requested_at: made });
    await loggedOut.from(TABLE).insert({ user_id: pat.id, suggested_id: zed.id, requested_at: made });
    check("Nobody can add suggestion_friend_requests rows directly, their own or anyone's", isDeepStrictEqual(await recordsInvolving(zed), []));
    await pat.client.from(TABLE).update({ accepted_at: null, requested_at: "2000-01-01T00:00:00Z" }).eq("user_id", pat.id);
    await quinn.client.from(TABLE).update({ accepted_at: null }).eq("suggested_id", quinn.id);
    await loggedOut.from(TABLE).update({ accepted_at: null }).eq("user_id", pat.id);
    check("...or change them", JSON.parse(before).length === 1 && JSON.stringify(await recordsBetween(pat, quinn)) === before, JSON.stringify(await recordsBetween(pat, quinn)));
    await pat.client.from(TABLE).delete().eq("user_id", pat.id);
    await quinn.client.from(TABLE).delete().eq("suggested_id", quinn.id);
    await loggedOut.from(TABLE).delete().eq("user_id", pat.id);
    check("...or remove them", JSON.parse(before).length === 1 && JSON.stringify(await recordsBetween(pat, quinn)) === before);
  }

  // --- Refused for everyone but admins ------------------------------------------
  const refusedCallers = [
    ["a stranger", stranger.client],
    ["an admin's friend", friend.client],
    ["an admin's group-mate", mate.client],
    ["a logged-in non-admin", sam.client],
    ["someone who asked from a suggestion", pat.client],
    ["a logged-out visitor", loggedOut],
  ];
  for (const [name, args] of [
    ["admin_daily_suggestion_friends", { p_from: `${Y}-12-01`, p_to: `${N}-01-03` }],
    ["admin_suggestion_friend_totals", undefined],
  ]) {
    const answered = [];
    for (const [who, client] of refusedCallers) {
      const { data, error } = args === undefined ? await client.rpc(name) : await client.rpc(name, args);
      if (error?.code !== "42501") answered.push(`${who}: ${error ? error.code : `answered ${JSON.stringify(data)?.length ?? 0} characters`}`);
    }
    check(`${name}() is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors`, answered.length === 0, answered.join("; "));
    const { error } = args === undefined ? await boss.client.rpc(name) : await boss.client.rpc(name, args);
    check(`...and ${name}() answers for an admin`, !error, error ? `${error.code} ${error.message}` : undefined);
  }

  // --- Setting up the figures ------------------------------------------------------------
  // Brisbane is UTC+10 all year: 13:59 UTC is 23:59 there, and 14:00 UTC is midnight.
  const one = await createTestPerson("SfrOne", { logIn: false });
  const two = await createTestPerson("SfrTwo", { logIn: false });
  const three = await createTestPerson("SfrThree", { logIn: false });
  {
    const { error } = await admin.from(TABLE).insert([
      // The earliest record: 1 December (10am in Brisbane), never accepted.
      { user_id: three.id, suggested_id: two.id, requested_at: `${Y}-12-01T00:00:00.000Z`, accepted_at: null },
      // Sent on 30 December, accepted at 23:59 on 31 December.
      { user_id: one.id, suggested_id: two.id, requested_at: `${Y}-12-30T02:00:00.000Z`, accepted_at: `${Y}-12-31T13:59:00.000Z` },
      // Sent at 23:59 on 31 December, never accepted.
      { user_id: one.id, suggested_id: three.id, requested_at: `${Y}-12-31T13:59:00.000Z`, accepted_at: null },
      // Sent and accepted at midnight, so on 1 January.
      { user_id: two.id, suggested_id: three.id, requested_at: `${Y}-12-31T14:00:00.000Z`, accepted_at: `${Y}-12-31T14:00:00.000Z` },
      // Sent on 1 January, accepted on 3 January.
      { user_id: three.id, suggested_id: one.id, requested_at: `${N}-01-01T05:00:00.000Z`, accepted_at: `${N}-01-03T01:00:00.000Z` },
    ]);
    check("(Setting up the suggestion records with the secret key worked)", !error, error?.message);
  }
  const answer = async (name, args) => {
    const { data, error } = args === undefined ? await boss.client.rpc(name) : await boss.client.rpc(name, args);
    return error ? { error: error.code, message: error.message } : data;
  };
  const daily = (from, to) => answer("admin_daily_suggestion_friends", { p_from: from, p_to: to });
  const totals = async () => {
    const data = await answer("admin_suggestion_friend_totals");
    return Array.isArray(data) && data.length === 1 ? data[0] : data;
  };
  const stored = async () => {
    const all = await admin.from(TABLE).select("user_id", { count: "exact", head: true });
    const accepted = await admin.from(TABLE).select("user_id", { count: "exact", head: true }).not("accepted_at", "is", null);
    return all.error || accepted.error ? null : { requests: all.count, accepted: accepted.count };
  };

  // --- admin_daily_suggestion_friends -------------------------------------------------------
  {
    const rows = await daily(`${Y}-12-30`, `${N}-01-03`);
    check(
      "admin_daily_suggestion_friends() gives every Brisbane day in order with requests sent and friendships accepted, zeros included",
      isDeepStrictEqual(rows, [
        { day: `${Y}-12-30`, requests: 1, accepted: 0 },
        { day: `${Y}-12-31`, requests: 1, accepted: 1 },
        { day: `${N}-01-01`, requests: 2, accepted: 1 },
        { day: `${N}-01-02`, requests: 0, accepted: 0 },
        { day: `${N}-01-03`, requests: 0, accepted: 1 },
      ]),
      JSON.stringify(rows),
    );
  }
  {
    const rows = await daily(`${Y}-12-31`, `${Y}-12-31`);
    check(
      "...counting 23:59 in Brisbane on that day (and midnight on the next), for a one-day range",
      isDeepStrictEqual(rows, [{ day: `${Y}-12-31`, requests: 1, accepted: 1 }]),
      JSON.stringify(rows),
    );
  }
  {
    // Nobody else has records before this run's December, so the first day with one is 1 December.
    const rows = await daily(null, `${N}-01-03`);
    check(
      "...with no start date, it starts from the first day with a record",
      Array.isArray(rows) && rows.length === 34 && isDeepStrictEqual(rows[0], { day: `${Y}-12-01`, requests: 1, accepted: 0 }) &&
        isDeepStrictEqual(rows[1], { day: `${Y}-12-02`, requests: 0, accepted: 0 }) &&
        isDeepStrictEqual(rows.at(-1), { day: `${N}-01-03`, requests: 0, accepted: 1 }) &&
        rows.reduce((sum, row) => sum + row.requests, 0) === 5 && rows.reduce((sum, row) => sum + row.accepted, 0) === 3,
      Array.isArray(rows) ? JSON.stringify({ rows: rows.length, first: rows[0], last: rows.at(-1) }) : JSON.stringify(rows),
    );
  }
  {
    // 1 500 days after the earliest record: no start date gives only the last 1 000 days.
    const end = new Date(Date.parse(`${Y}-12-01T00:00:00Z`) + 1500 * DAY).toISOString().slice(0, 10);
    const start = new Date(Date.parse(`${end}T00:00:00Z`) - 999 * DAY).toISOString().slice(0, 10);
    const rows = await daily(null, end);
    check(
      "...going back at most 1 000 days",
      Array.isArray(rows) && rows.length === 1000 && rows[0]?.day === start && rows.at(-1)?.day === end,
      Array.isArray(rows) ? JSON.stringify({ rows: rows.length, first: rows[0], last: rows.at(-1) }) : JSON.stringify(rows),
    );
  }
  {
    const rows = await daily(`${Y}-12-30`, `${Y}-12-30`);
    check(
      "...and gives counts only, never who asked whom",
      Array.isArray(rows) && rows.length === 1 && Object.keys(rows[0]).sort().join() === "accepted,day,requests",
      JSON.stringify(rows),
    );
  }
  {
    // Today's row includes the records Pat's taps made in this run.
    const today = new Date(serverNow() + 10 * 60 * MINUTE).toISOString().slice(0, 10);
    const midnight = new Date(Date.parse(`${today}T00:00:00+10:00`)).toISOString();
    const rows = await daily(today, today);
    const sent = await admin.from(TABLE).select("user_id", { count: "exact", head: true }).gte("requested_at", midnight);
    const accepted = await admin.from(TABLE).select("user_id", { count: "exact", head: true }).gte("accepted_at", midnight);
    check(
      "...and today's row counts the requests sent and accepted from suggestions today (this run's among them)",
      Array.isArray(rows) && rows.length === 1 && rows[0].day === today && rows[0].requests === sent.count && rows[0].accepted === accepted.count &&
        sent.count >= 5 && accepted.count >= 3,
      JSON.stringify({ rows, sent: sent.count, accepted: accepted.count }),
    );
  }

  // --- admin_suggestion_friend_totals --------------------------------------------------------
  {
    const row = await totals();
    const expected = await stored();
    check(
      "admin_suggestion_friend_totals() gives one row: every request sent from a suggestion, and how many were accepted, all time",
      Boolean(row) && !row.error && Object.keys(row).sort().join() === "accepted,requests" && Boolean(expected) &&
        row.requests === expected.requests && row.accepted === expected.accepted && expected.requests >= 10 && expected.accepted >= 6,
      JSON.stringify({ row, expected }),
    );
  }

  // --- A deleted account's records disappear ---------------------------------------------------
  {
    const before = await recordsInvolving(two);
    const totalsBefore = await totals();
    await deletePerson(two);
    const after = await recordsInvolving(two);
    check(
      "Deleting an account deletes the suggestion records it made and the ones made about it",
      Array.isArray(before) && before.length === 3 && isDeepStrictEqual(after, []),
      JSON.stringify({ before, after }),
    );
    const rows = await daily(`${Y}-12-30`, `${N}-01-03`);
    const totalsAfter = await totals();
    check(
      "...and takes them out of the daily figures and the totals",
      isDeepStrictEqual(rows, [
        { day: `${Y}-12-30`, requests: 0, accepted: 0 },
        { day: `${Y}-12-31`, requests: 1, accepted: 0 },
        { day: `${N}-01-01`, requests: 1, accepted: 0 },
        { day: `${N}-01-02`, requests: 0, accepted: 0 },
        { day: `${N}-01-03`, requests: 0, accepted: 1 },
      ]) &&
        Boolean(totalsBefore) && Boolean(totalsAfter) && !totalsBefore.error && !totalsAfter.error &&
        totalsBefore.requests - totalsAfter.requests === 3 && totalsBefore.accepted - totalsAfter.accepted === 2,
      JSON.stringify({ rows, totalsBefore, totalsAfter }),
    );
  }
}

// Midweek Mix metrics for the admin centre (docs: the mix-metrics spec):
// mix_opens, mix_listens and mix_spotify_open_days, written only by
// record_mix_open(p_prompt_id), record_mix_listen(p_answer_id) and
// record_mix_spotify_open(p_answer_id), always for the caller; and the
// admin-only admin_mix_prompts() and admin_mix_timeline(p_prompt_id), plus
// admin_users()'s mix_answers and mix_listens. Nobody reads or writes the
// three tables directly, their own rows included. A listen or a Spotify tap
// counts only for an answer the caller may read (the mix's own rules), so they
// can't be used to probe answers.
//
// It reuses whoCanSeeWhat()'s Sam, friend, group-mate and stranger, and
// adminFigures()'s Boss (an admin, whose friend and group-mate are
// whoCanSeeWhat()'s). The figures use accounts made with the secret key that
// never log in (MixAnn, MixBob…), with their connections, answers, opens,
// views, comments, listens and Spotify taps written with the secret key, on
// prompts filed under free Tuesdays from 1970 to 1989 (so they're never
// anyone's current mix). To check the tracking states it moves
// app_settings.mix_tracking_started_at into that time for a moment, and puts
// it back afterwards (and in cleanUp, if it stops early).
async function mixMetrics({ sam, friend, groupMate: mate, stranger }, { boss }) {
  console.log("\nMidweek Mix metrics");
  try {
    await mixMetricsChecks({ sam, friend, mate, stranger, boss });
  } catch (error) {
    check("The Midweek Mix metrics checks ran to the end", false, error.message);
  } finally {
    await restoreMixTracking();
  }
}

async function restoreMixTracking() {
  if (mixTrackingToRestore === undefined) return;
  const { error } = await admin.from("app_settings").update({ mix_tracking_started_at: mixTrackingToRestore }).eq("id", true);
  if (error) console.log(`Couldn't put mix_tracking_started_at back: ${error.message}`);
  else mixTrackingToRestore = undefined;
}

async function mixMetricsChecks({ sam, friend, mate, stranger, boss }) {
  const WEEK = 7 * DAY;
  const HOUR = 60 * 60 * 1000;
  const MINUTE = 60 * 1000;
  const iso = (time) => new Date(time).toISOString();
  const brisbaneDay = (time) => new Date(time + 10 * HOUR).toISOString().slice(0, 10);
  const why = (error) => (error ? `${error.code}: ${error.message}` : "no error");
  const text = (label) => `${TEST_PROMPT_PREFIX} ${runId} metrics ${label}`;
  const nothingUseful = (data) => data === null || data === undefined || data === "";
  const others = [
    ["a friend", friend],
    ["a group-mate", mate],
    ["a stranger", stranger],
  ];

  // Free Tuesdays from 1970 to 1989, in order, from a random one on.
  const { data: usedDates } = await admin.from("mix_prompts").select("opens_on");
  const used = new Set((usedDates ?? []).map((row) => row.opens_on));
  const freeTuesdays = Array.from({ length: 1000 }, (_, week) => iso(Date.UTC(1970, 0, 6) + week * WEEK).slice(0, 10)).filter(
    (date) => !used.has(date),
  );
  freeTuesdays.splice(0, randomBytes(2).readUInt16BE() % (freeTuesdays.length - 40));
  const nextTuesday = () => freeTuesdays.shift();
  const daysAfter = (date, days) => iso(Date.parse(`${date}T00:00:00Z`) + days * DAY).slice(0, 10);
  // A Brisbane time (UTC+10) on a day counted from a Tuesday, e.g. at(date, 1, "09:30").
  const at = (date, day, time) => Date.parse(`${daysAfter(date, day)}T${time}:00+10:00`);

  const addPrompt = async (row) => {
    const { data, error } = await admin.from("mix_prompts").insert(row).select("id, opens_on, prompt, opens_at, closes_at").maybeSingle();
    if (data) createdPromptIds.push(data.id);
    if (error) throw new Error(`Couldn't add a test prompt: ${error.message}`);
    return data;
  };
  const song = (trackId) => ({
    spotify_track_id: trackId,
    track_name: "Mix metrics song",
    artist_name: "Mix metrics artist",
    album_name: "Mix metrics album",
    album_art_url: "https://i.scdn.co/image/mixmetrics",
    spotify_url: `https://open.spotify.com/track/${trackId}`,
    preview_url: "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/mixmetrics.m4a",
    album_colour: "#3a86ff",
    music: { v: 2, title: "Mix metrics song", explicit: false },
  });

  // What's really stored, read as the server (null if the table can't be read).
  const stored = async (table, filters, columns = "*") => {
    let query = admin.from(table).select(columns);
    for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
    const { data, error } = await query;
    return error ? null : data;
  };
  const opensOf = (person, promptId) => stored("mix_opens", { user_id: person.id, prompt_id: promptId });
  const listensOf = (person, answerId) => stored("mix_listens", { user_id: person.id, answer_id: answerId });
  const spotifyOf = (person, promptId) => stored("mix_spotify_open_days", { user_id: person.id, prompt_id: promptId });
  const none = (rows) => Array.isArray(rows) && rows.length === 0;
  const one = (rows) => Array.isArray(rows) && rows.length === 1;

  const recordOpen = (client, promptId) => client.rpc("record_mix_open", { p_prompt_id: promptId });
  const recordListen = (client, answerId) => client.rpc("record_mix_listen", { p_answer_id: answerId });
  const recordSpotify = (client, answerId) => client.rpc("record_mix_spotify_open", { p_answer_id: answerId });

  // --- Prompts for recording ------------------------------------------------------------
  const openDate = nextTuesday();
  const open = await addPrompt({
    opens_on: openDate,
    prompt: text("open"),
    opens_at: iso(at(openDate, 0, "00:00")),
    closes_at: iso(serverNow() + DAY),
  });
  const closedDate = nextTuesday();
  const closed = await addPrompt({ opens_on: closedDate, prompt: text("closed") });
  const futureDate = nextTuesday();
  const future = await addPrompt({
    opens_on: futureDate,
    prompt: text("not opened"),
    opens_at: "2090-01-03T00:00:00+10:00",
    closes_at: "2090-01-05T23:59:59+10:00",
  });

  // --- record_mix_open ---------------------------------------------------------------------
  {
    const { error } = await recordOpen(loggedOut, open.id);
    check("Logged-out visitors can't record a Midweek Mix open", Boolean(error), "it answered");
  }
  {
    const before = await opensOf(stranger, open.id);
    await sam.client.rpc("record_mix_open", { p_prompt_id: open.id, p_user_id: stranger.id });
    const after = await opensOf(stranger, open.id);
    check("record_mix_open() takes no user id: Sam can't record an open for the stranger", none(before) && none(after), JSON.stringify(after));
  }
  {
    const { data, error } = await recordOpen(sam.client, open.id);
    const rows = await opensOf(sam, open.id);
    check(
      "Opening the mix while the prompt is open records the caller's open, now",
      !error && one(rows) && Math.abs(Date.parse(rows[0].opened_at) - serverNow()) < 2 * MINUTE,
      error ? why(error) : JSON.stringify(rows),
    );
    check("...and record_mix_open() returns nothing", !error && nothingUseful(data), error ? why(error) : JSON.stringify(data));
  }
  {
    const first = await opensOf(sam, open.id);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const again = await recordOpen(sam.client, open.id);
    const both = await Promise.all([recordOpen(sam.client, open.id), recordOpen(sam.client, open.id)]);
    const rows = await opensOf(sam, open.id);
    check(
      "Opening it again, even twice at once, keeps one open at the first time",
      one(first) && !again.error && both.every((result) => !result.error) && one(rows) && rows[0].opened_at === first[0].opened_at,
      JSON.stringify({ errors: [again, ...both].map((result) => result.error?.code), first, rows }),
    );
  }
  {
    const errors = [];
    for (const [, person] of others) errors.push((await recordOpen(person.client, open.id)).error);
    const theirs = await Promise.all(others.map(([, person]) => opensOf(person, open.id)));
    const samsRows = await opensOf(sam, open.id);
    check(
      "Friends, group-mates and strangers each record their own open (anyone signed in can open the mix), never on Sam's",
      errors.every((error) => !error) && theirs.every(one) && one(samsRows),
      JSON.stringify({ errors: errors.map((error) => error?.code), theirs }),
    );
  }
  for (const [label, promptId] of [
    ["a prompt that has closed", closed.id],
    ["a prompt that hasn't opened yet", future.id],
    ["a prompt that doesn't exist", randomUUID()],
  ]) {
    const { data, error } = await recordOpen(friend.client, promptId);
    const rows = await opensOf(friend, promptId);
    check(`Opening it for ${label} records nothing, without an error`, !error && nothingUseful(data) && none(rows), error ? why(error) : JSON.stringify(rows));
  }

  // --- record_mix_listen and record_mix_spotify_open, while it's open --------------------------
  const { data: samsAnswer, error: samsAnswerError } = await sam.client
    .from("mix_answers")
    .insert({ prompt_id: open.id, ...song(`MixM${runId}Sam`) })
    .select("id")
    .maybeSingle();
  check("(Set-up) Sam answers the open prompt", !samsAnswerError && Boolean(samsAnswer?.id), why(samsAnswerError));
  const samsAnswerId = samsAnswer?.id ?? randomUUID();

  {
    const listen = await recordListen(loggedOut, samsAnswerId);
    const spotify = await recordSpotify(loggedOut, samsAnswerId);
    check("Logged-out visitors can't record a mix listen", Boolean(listen.error), "it answered");
    check("...or a mix Spotify open", Boolean(spotify.error), "it answered");
  }
  {
    const { data, error } = await recordListen(sam.client, samsAnswerId);
    const rows = await listensOf(sam, samsAnswerId);
    check("Listening to your own answer records nothing, without an error", !error && nothingUseful(data) && none(rows), error ? why(error) : JSON.stringify(rows));
  }
  // Before answering, on another open prompt that only Sam and the stranger
  // answer.
  {
    const openTooDate = nextTuesday();
    const openToo = await addPrompt({
      opens_on: openTooDate,
      prompt: text("open too"),
      opens_at: iso(at(openTooDate, 0, "00:00")),
      closes_at: iso(serverNow() + DAY),
    });
    const { data: samsOther, error: samsOtherError } = await sam.client
      .from("mix_answers")
      .insert({ prompt_id: openToo.id, ...song(`MixM${runId}SamToo`) })
      .select("id")
      .maybeSingle();
    const strangers = await stranger.client.from("mix_answers").insert({ prompt_id: openToo.id, ...song(`MixM${runId}Stranger`) });
    check("(Set-up) Sam and the stranger answer another open prompt", !samsOtherError && Boolean(samsOther?.id) && !strangers.error, why(samsOtherError ?? strangers.error));
    const samsOtherId = samsOther?.id ?? randomUUID();
    for (const [who, person] of [
      ["a friend", friend],
      ["a group-mate", mate],
    ]) {
      const listen = await recordListen(person.client, samsOtherId);
      const listens = await listensOf(person, samsOtherId);
      check(
        `While it's open, ${who} who hasn't answered has their listen of Sam's answer counted`,
        !listen.error && one(listens),
        listen.error ? why(listen.error) : JSON.stringify(listens),
      );
      const spotify = await recordSpotify(person.client, samsOtherId);
      const spotifyRows = await spotifyOf(person, openToo.id);
      check(
        `...and a Spotify open from it (${who})`,
        !spotify.error && one(spotifyRows) && spotifyRows[0].opens === 1,
        spotify.error ? why(spotify.error) : JSON.stringify(spotifyRows),
      );
    }
    for (const [how, answerId, promptId] of [
      ["who hasn't answered", samsAnswerId, open.id],
      ["who has answered", samsOtherId, openToo.id],
    ]) {
      const listen = await recordListen(stranger.client, answerId);
      const spotify = await recordSpotify(stranger.client, answerId);
      check(
        `While it's open, a stranger ${how} can't record a listen of Sam's answer, or a Spotify open from it (no error, nothing stored)`,
        !listen.error && !spotify.error && none(await listensOf(stranger, answerId)) && none(await spotifyOf(stranger, promptId)),
        why(listen.error ?? spotify.error),
      );
    }
  }
  // An answer to a prompt that hasn't opened (written with the secret key),
  // for a friend who has answered it too.
  {
    const { data: rows, error: setError } = await admin
      .from("mix_answers")
      .insert([
        { user_id: sam.id, prompt_id: future.id, ...song(`MixM${runId}SamSoon`) },
        { user_id: friend.id, prompt_id: future.id, ...song(`MixM${runId}FriendSoon`) },
      ])
      .select("id, user_id");
    const samsSoon = rows?.find((row) => row.user_id === sam.id)?.id;
    check("(Set-up) Sam and the friend have answers to a prompt that hasn't opened", !setError && Boolean(samsSoon), why(setError));
    const answerId = samsSoon ?? randomUUID();
    const results = [];
    for (const person of [friend, mate]) results.push(await recordListen(person.client, answerId), await recordSpotify(person.client, answerId));
    check(
      "Listens and Spotify opens of an answer to a prompt that hasn't opened aren't counted (no error, nothing stored)",
      Boolean(samsSoon) &&
        results.every((result) => !result.error) &&
        none(await stored("mix_listens", { answer_id: answerId })) &&
        none(await stored("mix_spotify_open_days", { prompt_id: future.id })),
      why(results.find((result) => result.error)?.error),
    );
  }
  {
    const { data, error } = await recordListen(friend.client, randomUUID());
    check("A listen of an answer that doesn't exist records nothing, without an error", !error && nothingUseful(data), why(error));
  }

  // The friend answers too. (What's counted before that is above.)
  {
    const { error } = await friend.client.from("mix_answers").insert({ prompt_id: open.id, ...song(`MixM${runId}Friend`) });
    check("(Set-up) The friend answers the open prompt", !error, why(error));
  }
  {
    const { data, error } = await recordListen(friend.client, samsAnswerId);
    const rows = await listensOf(friend, samsAnswerId);
    check(
      "Once a friend has answered, their listen of Sam's answer is recorded, now",
      !error && one(rows) && Math.abs(Date.parse(rows[0].listened_at) - serverNow()) < 2 * MINUTE,
      error ? why(error) : JSON.stringify(rows),
    );
    check("...and record_mix_listen() returns nothing", !error && nothingUseful(data), error ? why(error) : JSON.stringify(data));
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const again = await Promise.all([recordListen(friend.client, samsAnswerId), recordListen(friend.client, samsAnswerId)]);
    const after = await listensOf(friend, samsAnswerId);
    check(
      "...and listening again, even twice at once, keeps one listen at the first time",
      again.every((result) => !result.error) && one(rows) && one(after) && after[0].listened_at === rows[0].listened_at,
      JSON.stringify({ errors: again.map((result) => result.error?.code), rows, after }),
    );
  }
  {
    const before = await listensOf(stranger, samsAnswerId);
    await friend.client.rpc("record_mix_listen", { p_answer_id: samsAnswerId, p_user_id: stranger.id });
    await friend.client.rpc("record_mix_spotify_open", { p_answer_id: samsAnswerId, p_user_id: stranger.id });
    check(
      "record_mix_listen() and record_mix_spotify_open() take no user id: the friend can't record for the stranger",
      none(before) && none(await listensOf(stranger, samsAnswerId)) && none(await spotifyOf(stranger, open.id)),
    );
  }
  {
    const today = brisbaneDay(serverNow());
    const { data, error } = await recordSpotify(friend.client, samsAnswerId);
    const rows = await spotifyOf(friend, open.id);
    check(
      "A friend's Spotify tap on Sam's answer makes a row for the answer's prompt and today's Brisbane date, with 1",
      !error && one(rows) && rows[0].day === today && rows[0].opens === 1,
      error ? why(error) : JSON.stringify(rows),
    );
    check("...and record_mix_spotify_open() returns nothing", !error && nothingUseful(data), error ? why(error) : JSON.stringify(data));
    const second = await recordSpotify(friend.client, samsAnswerId);
    const both = await Promise.all([recordSpotify(friend.client, samsAnswerId), recordSpotify(friend.client, samsAnswerId)]);
    const after = await spotifyOf(friend, open.id);
    check(
      "...another adds 1, and two at the same moment add 2",
      !second.error && both.every((result) => !result.error) && one(after) && after[0].opens === 4,
      JSON.stringify({ errors: [second, ...both].map((result) => result.error?.code), after }),
    );
  }
  {
    const today = brisbaneDay(serverNow());
    const { error: setError } = await admin
      .from("mix_spotify_open_days")
      .update({ opens: 198 })
      .eq("user_id", friend.id)
      .eq("prompt_id", open.id)
      .eq("day", today);
    const first = await recordSpotify(friend.client, samsAnswerId);
    const second = await recordSpotify(friend.client, samsAnswerId);
    const atCap = await spotifyOf(friend, open.id);
    check(
      "Mix Spotify opens count up to 200 per person, prompt and Brisbane date",
      !setError && !first.error && !second.error && one(atCap) && atCap[0].opens === 200,
      setError ? why(setError) : JSON.stringify(atCap),
    );
    const beyond = [await recordSpotify(friend.client, samsAnswerId), await recordSpotify(friend.client, samsAnswerId)];
    const together = await Promise.all([recordSpotify(friend.client, samsAnswerId), recordSpotify(friend.client, samsAnswerId)]);
    const after = await spotifyOf(friend, open.id);
    check(
      "...and calls beyond 200 are accepted without an error but not counted, even two at once",
      [...beyond, ...together].every((result) => !result.error && nothingUseful(result.data)) && one(after) && after[0].opens === 200,
      JSON.stringify({ errors: [...beyond, ...together].map((result) => result.error?.code), after }),
    );
  }

  // --- Once it has closed --------------------------------------------------------------------
  {
    const { error } = await admin.from("mix_prompts").update({ closes_at: iso(serverNow() - MINUTE) }).eq("id", open.id);
    check("(Set-up) The prompt is closed", !error, why(error));
  }
  {
    const listen = await recordListen(mate.client, samsAnswerId);
    const spotify = await recordSpotify(mate.client, samsAnswerId);
    check(
      "Once it has closed, a group-mate who never answered records a listen of Sam's answer",
      !listen.error && one(await listensOf(mate, samsAnswerId)),
      why(listen.error),
    );
    check("...and a Spotify open from it", !spotify.error && (await spotifyOf(mate, open.id))?.[0]?.opens === 1, why(spotify.error));
  }
  {
    const listen = await recordListen(stranger.client, samsAnswerId);
    const spotify = await recordSpotify(stranger.client, samsAnswerId);
    check(
      "...but a stranger still records neither (no error, nothing stored)",
      !listen.error && !spotify.error && none(await listensOf(stranger, samsAnswerId)) && none(await spotifyOf(stranger, open.id)),
      why(listen.error ?? spotify.error),
    );
  }
  {
    const { error } = await recordOpen(mate.client, open.id);
    const rows = await opensOf(mate, open.id);
    check("...and opening it now it has closed changes nothing", !error && one(rows), error ? why(error) : JSON.stringify(rows));
  }
  {
    const opensColumns = Object.keys((await stored("mix_opens", { user_id: sam.id, prompt_id: open.id }))?.[0] ?? {}).sort().join();
    const listensColumns = Object.keys((await stored("mix_listens", { user_id: friend.id, answer_id: samsAnswerId }))?.[0] ?? {}).sort().join();
    const spotifyColumns = Object.keys((await stored("mix_spotify_open_days", { user_id: friend.id, prompt_id: open.id }))?.[0] ?? {}).sort().join();
    check(
      "The three tables keep only who, which prompt or answer, when, and the count",
      opensColumns === "opened_at,prompt_id,user_id" && listensColumns === "answer_id,listened_at,user_id" && spotifyColumns === "day,opens,prompt_id,user_id",
      JSON.stringify({ opensColumns, listensColumns, spotifyColumns }),
    );
  }

  // --- Reading and writing the three tables directly ------------------------------------------
  const readers = [
    ["Sam", sam.client],
    ["a friend", friend.client],
    ["a group-mate", mate.client],
    ["a stranger", stranger.client],
    ["an admin", boss.client],
    ["a logged-out visitor", loggedOut],
  ];
  for (const [table, owner, filter] of [
    ["mix_opens", sam, { prompt_id: open.id }],
    ["mix_listens", friend, { answer_id: samsAnswerId }],
    ["mix_spotify_open_days", friend, { prompt_id: open.id }],
  ]) {
    const storedRows = JSON.stringify(await stored(table, { user_id: owner.id, ...filter }));
    const readBy = [];
    for (const [who, client] of readers) {
      const { data, error } = await client.from(table).select("*").eq("user_id", owner.id);
      if (!error && data.length > 0) readBy.push(who);
    }
    check(`Nobody reads ${table} directly, not even the person whose rows they are, an admin or a logged-out visitor`, JSON.parse(storedRows)?.length > 0 && readBy.length === 0, readBy.join(", "));

    const changes = { mix_opens: { opened_at: "1970-01-01T00:00:00Z" }, mix_listens: { listened_at: "1970-01-01T00:00:00Z" }, mix_spotify_open_days: { opens: 1 } }[table];
    for (const [, client] of readers) {
      await client.from(table).insert({ user_id: owner.id, ...filter, ...changes, ...(table === "mix_spotify_open_days" ? { day: "1971-01-01" } : {}) });
      await client.from(table).update(changes).eq("user_id", owner.id);
      await client.from(table).delete().eq("user_id", owner.id);
    }
    check(`...and nobody adds, changes or removes ${table} rows directly, their own included`, JSON.stringify(await stored(table, { user_id: owner.id, ...filter })) === storedRows && JSON.parse(storedRows)?.length > 0, storedRows);
  }

  // --- The admin functions: refused for everyone but admins --------------------------------------
  const refusedCallers = [
    ["a stranger", stranger.client],
    ["an admin's friend", friend.client],
    ["an admin's group-mate", mate.client],
    ["a logged-in non-admin", sam.client],
    ["a logged-out visitor", loggedOut],
  ];
  for (const [name, args] of [
    ["admin_mix_prompts", undefined],
    ["admin_mix_timeline", { p_prompt_id: open.id }],
  ]) {
    const answered = [];
    for (const [who, client] of refusedCallers) {
      const { data, error } = await client.rpc(name, args);
      if (error?.code !== "42501") answered.push(`${who}: ${error ? error.code : `answered ${JSON.stringify(data)?.length ?? 0} characters`}`);
    }
    check(`${name}() is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors`, answered.length === 0, answered.join("; "));
    const { error } = await boss.client.rpc(name, args);
    check(`...and ${name}() answers for an admin`, !error, error ? `${error.code} ${error.message}` : undefined);
  }

  // --- Setting up the figures ------------------------------------------------------------------
  const setUp = [];
  const note = (label, { error }) => {
    if (error) setUp.push(`${label}: ${error.message}`);
  };
  const createWithoutLogin = async (label) => {
    const { data, error } = await admin.auth.admin.createUser({
      email: `${TEST_EMAIL_PREFIX}${runId}-${label.toLowerCase()}@${TEST_EMAIL_DOMAIN}`,
      password: randomBytes(24).toString("base64url"),
      email_confirm: true,
      user_metadata: { display_name: `Test ${label} ${runId}` },
      app_metadata: { created_by: "radia-server" },
    });
    if (error) throw new Error(`Couldn't create test account ${label}: ${error.message}`);
    createdUserIds.push(data.user.id);
    // No connections but the ones made below (not even the owner's).
    await admin.from("friendships").delete().eq("user_id", data.user.id);
    await admin.from("friendships").delete().eq("friend_id", data.user.id);
    return { id: data.user.id, label };
  };
  const people = {};
  for (const name of ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal", "Kim"]) people[name] = await createWithoutLogin(`Mix${name}`);
  const { Ann, Bob, Cat, Dan, Eve, Fay, Gus, Hal, Kim } = people;

  // Ann's connections: Bob, Dan, Eve, Fay and Hal (5). Bob's and Dan's: Ann
  // (1 each). Cat has none.
  for (const other of [Bob, Dan, Eve, Fay, Hal]) {
    note(`Ann and ${other.label}`, await admin.from("friendships").insert([
      { user_id: Ann.id, friend_id: other.id },
      { user_id: other.id, friend_id: Ann.id },
    ]));
  }

  // Three prompts in a row: closed before tracking started ("none"), open
  // when it started ("partial"), and opened after ("full"), with tracking
  // starting on the middle one's Wednesday at noon. And a short test prompt.
  const noneDate = nextTuesday();
  const partialDate = nextTuesday();
  const fullDate = nextTuesday();
  const shortDate = nextTuesday();
  const pNone = await addPrompt({ opens_on: noneDate, prompt: text("before tracking") });
  const pPartial = await addPrompt({ opens_on: partialDate, prompt: text("partly tracked") });
  const pFull = await addPrompt({ opens_on: fullDate, prompt: text("fully tracked") });
  const pShort = await addPrompt({
    opens_on: shortDate,
    prompt: text("short"),
    opens_at: iso(at(shortDate, 0, "10:30")),
    closes_at: iso(at(shortDate, 0, "13:20")),
  });
  const trackingStart = at(partialDate, 1, "12:00");
  {
    const { data, error } = await admin.from("app_settings").select("mix_tracking_started_at").single();
    if (error) {
      setUp.push(`reading mix_tracking_started_at: ${error.message}`);
    } else {
      mixTrackingToRestore = data.mix_tracking_started_at;
      check("app_settings has mix_tracking_started_at, filled in", Boolean(data.mix_tracking_started_at), JSON.stringify(data));
      note("moving mix_tracking_started_at", await admin.from("app_settings").update({ mix_tracking_started_at: iso(trackingStart) }).eq("id", true));
    }
  }

  // Everyone joined before the first of these prompts, except Kim, who
  // joined after the fully tracked one closed.
  for (const person of [Ann, Bob, Cat, Dan, Eve, Fay, Gus, Hal]) {
    note(`${person.label}'s created_at`, await admin.from("profiles").update({ created_at: iso(at(noneDate, -7, "09:00")) }).eq("id", person.id));
  }
  note("Kim's created_at", await admin.from("profiles").update({ created_at: iso(at(fullDate, 4, "09:00")) }).eq("id", Kim.id));

  // Answers (created_at in Brisbane time): on the fully tracked prompt Ann
  // on Tuesday, Bob on Wednesday, Dan on Thursday morning and Cat in the last
  // 6 hours before it closed (Friday 18:30).
  const answerOf = {};
  const addAnswer = async (key, person, prompt, time) => {
    const { data, error } = await admin
      .from("mix_answers")
      .insert({ prompt_id: prompt.id, user_id: person.id, ...song(`MixM${runId}${key}`), created_at: iso(time) })
      .select("id")
      .maybeSingle();
    if (error) setUp.push(`answer ${key}: ${error.message}`);
    answerOf[key] = data?.id ?? randomUUID();
  };
  await addAnswer("AnnFull", Ann, pFull, at(fullDate, 0, "09:00"));
  await addAnswer("BobFull", Bob, pFull, at(fullDate, 1, "10:00"));
  await addAnswer("DanFull", Dan, pFull, at(fullDate, 2, "08:00"));
  await addAnswer("CatFull", Cat, pFull, at(fullDate, 3, "18:30"));
  await addAnswer("AnnPartial", Ann, pPartial, at(partialDate, 0, "10:00"));
  await addAnswer("BobPartial", Bob, pPartial, at(partialDate, 1, "15:00"));
  await addAnswer("AnnNone", Ann, pNone, at(noneDate, 0, "10:00"));

  // Opens. On the fully tracked prompt: Ann (before answering), Cat (after
  // answering), Dan, Eve, Fay and Gus; Bob answered without an open. Hal
  // never opened it. On the partly tracked one, Eve after tracking started.
  // On the short prompt, Fay at 12:10.
  note("opens", await admin.from("mix_opens").insert([
    { user_id: Ann.id, prompt_id: pFull.id, opened_at: iso(at(fullDate, 0, "08:30")) },
    { user_id: Cat.id, prompt_id: pFull.id, opened_at: iso(at(fullDate, 3, "19:00")) },
    { user_id: Dan.id, prompt_id: pFull.id, opened_at: iso(at(fullDate, 1, "12:00")) },
    { user_id: Eve.id, prompt_id: pFull.id, opened_at: iso(at(fullDate, 0, "10:00")) },
    { user_id: Fay.id, prompt_id: pFull.id, opened_at: iso(at(fullDate, 1, "09:00")) },
    { user_id: Gus.id, prompt_id: pFull.id, opened_at: iso(at(fullDate, 2, "22:00")) },
    { user_id: Eve.id, prompt_id: pPartial.id, opened_at: iso(at(partialDate, 1, "14:00")) },
    { user_id: Fay.id, prompt_id: pShort.id, opened_at: iso(at(shortDate, 0, "12:10")) },
  ]));

  // Views. Ann's answer: Dan, Eve, Bob and Hal, and Ann herself (not
  // counted). Bob's: Ann, Fay, Gus and Eve. Dan's: nobody. Cat's: only Cat.
  // So 8 views of 4 answers; reach 4 of Ann's 5 connections (80%), Bob's 1
  // of 1 (100%), Dan's 0 of 1 (0%), and Cat has no connections: 60% on
  // average. Openers who viewed someone else's answer: Ann, Bob, Dan, Eve,
  // Fay and Gus (Cat saw only her own; Hal never opened).
  const viewedAt = iso(at(fullDate, 2, "12:00"));
  note("views", await admin.from("mix_views").insert([
    ...[Dan, Eve, Bob, Hal, Ann].map((person) => ({ user_id: person.id, answer_id: answerOf.AnnFull, viewed_at: viewedAt })),
    ...[Ann, Fay, Gus, Eve].map((person) => ({ user_id: person.id, answer_id: answerOf.BobFull, viewed_at: viewedAt })),
    { user_id: Cat.id, answer_id: answerOf.CatFull, viewed_at: viewedAt },
  ]));
  // Comments: Ann on her own answer (it counts: it's conversation), Dan on
  // Ann's and on Bob's, Eve on Ann's. 4 comments from 3 people.
  note("comments", await admin.from("mix_comments").insert([
    { user_id: Ann.id, answer_id: answerOf.AnnFull, body: "Mix metrics secret comment" },
    { user_id: Dan.id, answer_id: answerOf.AnnFull, body: "Mix metrics secret comment" },
    { user_id: Dan.id, answer_id: answerOf.BobFull, body: "Mix metrics secret comment" },
    { user_id: Eve.id, answer_id: answerOf.AnnFull, body: "Mix metrics secret comment" },
  ]));
  // Listens: Dan and Eve heard Ann's, Ann heard Bob's, Eve heard Dan's (4 on
  // the fully tracked prompt); Dan heard Ann's on the partly tracked one.
  note("listens", await admin.from("mix_listens").insert([
    { user_id: Dan.id, answer_id: answerOf.AnnFull },
    { user_id: Eve.id, answer_id: answerOf.AnnFull },
    { user_id: Ann.id, answer_id: answerOf.BobFull },
    { user_id: Eve.id, answer_id: answerOf.DanFull },
    { user_id: Dan.id, answer_id: answerOf.AnnPartial },
  ]));
  // Spotify taps on the fully tracked prompt: Dan 3, Eve 1 + 4 on two days (8).
  note("Spotify taps", await admin.from("mix_spotify_open_days").insert([
    { user_id: Dan.id, prompt_id: pFull.id, day: fullDate, opens: 3 },
    { user_id: Eve.id, prompt_id: pFull.id, day: fullDate, opens: 1 },
    { user_id: Eve.id, prompt_id: pFull.id, day: daysAfter(fullDate, 1), opens: 4 },
    { user_id: Dan.id, prompt_id: pPartial.id, day: partialDate, opens: 2 },
  ]));
  check("(Setting up the Midweek Mix figures with the secret key worked)", setUp.length === 0, setUp.join("; "));

  const countProfiles = async (before) => {
    const { count, error } = await admin.from("profiles").select("id", { count: "exact", head: true }).lte("created_at", before);
    return error ? null : count;
  };
  const prompts = async () => {
    const { data, error } = await boss.client.rpc("admin_mix_prompts");
    return error ? { error: why(error) } : data;
  };
  const rowFor = (rows, prompt) => (Array.isArray(rows) ? rows.find((row) => row.prompt_id === prompt.id) : undefined);
  const near = (value, expected, within) => value !== null && value !== undefined && Math.abs(Number(value) - expected) <= within;

  // --- admin_mix_prompts ---------------------------------------------------------------------
  {
    const rows = await prompts();
    const ids = Array.isArray(rows) ? rows.map((row) => row.prompt_id) : [];
    const order = [pNone, pPartial, pFull].map((prompt) => ids.indexOf(prompt.id));
    check(
      "admin_mix_prompts() gives one row per opened prompt, oldest first",
      Array.isArray(rows) && order.every((index) => index >= 0) && order[0] < order[1] && order[1] < order[2] &&
        ids.includes(open.id) && ids.includes(closed.id) && new Set(ids).size === ids.length &&
        rows.every((row, index) => index === 0 || Date.parse(rows[index - 1].opens_at) <= Date.parse(row.opens_at)),
      JSON.stringify(Array.isArray(rows) ? { order, count: rows.length } : rows),
    );
    check("...and leaves out a prompt that hasn't opened yet", Array.isArray(rows) && !ids.includes(future.id));
    const row = rowFor(rows, pFull);
    const columns =
      "answers,answers_day_1,answers_day_2,answers_day_3,answers_day_4,answers_final_6h,avg_reach_percent,avg_views_per_answer,closes_at,commenters,comments,eligible,listens,opened,opens_at,opens_on,prompt,prompt_id,spotify_opens,tracking,viewers_who_opened,views";
    check(
      "...with only the prompt, its times, its tracking state and counts (no songs, captions, comments or people)",
      Boolean(row) && Object.keys(row).sort().join() === columns,
      JSON.stringify(row && Object.keys(row).sort()),
    );
    check(
      "...and the prompt's date, words and times",
      Boolean(row) && row.opens_on === fullDate && row.prompt === text("fully tracked") &&
        Date.parse(row.opens_at) === Date.parse(pFull.opens_at) && Date.parse(row.closes_at) === Date.parse(pFull.closes_at),
      JSON.stringify(row && { opens_on: row.opens_on, prompt: row.prompt, opens_at: row.opens_at, closes_at: row.closes_at }),
    );
    check(
      "...and its tracking state: none for a prompt that closed before tracking began, partial for one open when it began, full after",
      rowFor(rows, pNone)?.tracking === "none" && rowFor(rows, pPartial)?.tracking === "partial" && row?.tracking === "full",
      JSON.stringify([rowFor(rows, pNone)?.tracking, rowFor(rows, pPartial)?.tracking, row?.tracking]),
    );
    const eligible = await countProfiles(pFull.closes_at);
    check(
      "eligible: the accounts that existed when the prompt closed (not someone who joined later)",
      Boolean(row) && eligible !== null && row.eligible === eligible && eligible >= 8,
      JSON.stringify({ got: row?.eligible, expected: eligible }),
    );
    check("answers: everyone who answered the prompt", row?.answers === 4, JSON.stringify(row?.answers));
    check("opened: people with an open or an answer (Bob answered without an open; Hal only viewed)", row?.opened === 7, JSON.stringify(row?.opened));
    check(
      "viewers_who_opened: openers who viewed someone else's answer (not Cat, who saw only her own, nor Hal, who never opened)",
      row?.viewers_who_opened === 6,
      JSON.stringify(row?.viewers_who_opened),
    );
    check("views: views of answers, leaving out people viewing their own", row?.views === 8, JSON.stringify(row?.views));
    check("listens: previews heard on the prompt's answers (not another prompt's)", row?.listens === 4, JSON.stringify(row?.listens));
    check("comments and commenters: every comment, your own answer's included, and who wrote them", row?.comments === 4 && row?.commenters === 3, JSON.stringify(row && [row.comments, row.commenters]));
    check("spotify_opens: the prompt's mix Spotify taps, over every day", row?.spotify_opens === 8, JSON.stringify(row?.spotify_opens));
    check(
      "answers by day: day 1 (Tuesday), day 2 (Wednesday), day 3 (Thursday), day 4 (Friday), and the last 6 hours before close",
      row?.answers_day_1 === 1 && row?.answers_day_2 === 1 && row?.answers_day_3 === 1 && row?.answers_day_4 === 1 && row?.answers_final_6h === 1,
      JSON.stringify(row && [row.answers_day_1, row.answers_day_2, row.answers_day_3, row.answers_day_4, row.answers_final_6h]),
    );
    check("avg_views_per_answer: views ÷ answers", Boolean(row) && near(row.avg_views_per_answer, 2, 0.01), JSON.stringify(row?.avg_views_per_answer));
    check(
      "avg_reach_percent: the average share of each answerer's connections who viewed their answer, leaving out answerers with no connections",
      Boolean(row) && row.avg_reach_percent !== null && near(row.avg_reach_percent, 60, 0.5),
      JSON.stringify(row?.avg_reach_percent),
    );
    const partial = rowFor(rows, pPartial);
    check(
      "A partly tracked prompt's opened still includes everyone who answered (Ann and Bob, and Eve's open)",
      partial?.answers === 2 && partial?.opened === 3,
      JSON.stringify(partial && { answers: partial.answers, opened: partial.opened }),
    );
    const before = rowFor(rows, pNone);
    check(
      "A prompt from before tracking still has its answers and views, and an answer nobody viewed (its answerer has connections) has 0% reach, not null",
      before?.answers === 1 && before?.views === 0 && before?.avg_reach_percent !== null && near(before?.avg_reach_percent, 0, 0.001),
      JSON.stringify(before && { answers: before.answers, views: before.views, reach: before.avg_reach_percent }),
    );
    const empty = rowFor(rows, closed);
    check(
      "A prompt with no answers has null averages",
      empty?.answers === 0 && empty?.avg_views_per_answer === null && empty?.avg_reach_percent === null,
      JSON.stringify(empty && { answers: empty.answers, views: empty.avg_views_per_answer, reach: empty.avg_reach_percent }),
    );
  }
  {
    // The recording prompt is closed now, but was open a moment ago: check
    // "accounts so far" on a prompt that's still open instead.
    const stillOpenDate = nextTuesday();
    const stillOpen = await addPrompt({
      opens_on: stillOpenDate,
      prompt: text("still open"),
      opens_at: iso(at(stillOpenDate, 0, "00:00")),
      closes_at: iso(serverNow() + DAY),
    });
    const low = await countProfiles(iso(serverNow() + DAY * 365 * 100));
    const row = rowFor(await prompts(), stillOpen);
    const high = await countProfiles(iso(serverNow() + DAY * 365 * 100));
    check(
      "eligible, while a prompt is still open: every account so far",
      Boolean(row) && low !== null && high !== null && row.eligible >= low && row.eligible <= high,
      JSON.stringify({ got: row?.eligible, low, high }),
    );
  }

  // --- admin_mix_timeline -----------------------------------------------------------------------
  {
    const { data, error } = await boss.client.rpc("admin_mix_timeline", { p_prompt_id: pFull.id });
    const rows = Array.isArray(data) ? data : [];
    const expected = Array.from({ length: 96 }, (_, index) => ({ hour: Date.parse(pFull.opens_at) + index * HOUR, opens: 0, answers: 0 }));
    const hourOf = (day, time) => (at(fullDate, day, time) - Date.parse(pFull.opens_at)) / HOUR;
    // First opens: the earlier of each person's open and answer.
    for (const [day, time] of [[0, "08:00"], [0, "10:00"], [1, "09:00"], [1, "10:00"], [1, "12:00"], [3, "18:00"], [2, "22:00"]]) {
      expected[hourOf(day, time)].opens += 1;
    }
    for (const [day, time] of [[0, "09:00"], [1, "10:00"], [2, "08:00"], [3, "18:00"]]) expected[hourOf(day, time)].answers += 1;
    const got = rows.map((row) => ({ hour: Date.parse(row.hour), opens: row.opens, answers: row.answers }));
    check(
      "admin_mix_timeline() gives every hour from the prompt opening to it closing (96 for Tuesday to Friday), zeros included",
      !error && rows.length === 96 && got[0]?.hour === Date.parse(pFull.opens_at) && got.at(-1)?.hour === at(fullDate, 3, "23:00"),
      error ? why(error) : JSON.stringify({ rows: rows.length, first: rows[0], last: rows.at(-1) }),
    );
    check("...with only the hour and its counts", rows.length > 0 && Object.keys(rows[0]).sort().join() === "answers,hour,opens", JSON.stringify(rows[0]));
    check(
      "...counting each person's first open (the earlier of their open and their answer) and each answer in its hour",
      isDeepStrictEqual(got, expected),
      JSON.stringify(got.map((row, index) => [index, row.opens, row.answers]).filter(([, opens, answers]) => opens || answers)),
    );
  }
  {
    const { data, error } = await boss.client.rpc("admin_mix_timeline", { p_prompt_id: pShort.id });
    const got = (Array.isArray(data) ? data : []).map((row) => ({ hour: Date.parse(row.hour), opens: row.opens, answers: row.answers }));
    check(
      "...and for a short test prompt (10:30 to 13:20), the hours from 10:00 to 13:00 whatever its length",
      !error && isDeepStrictEqual(got, [
        { hour: at(shortDate, 0, "10:00"), opens: 0, answers: 0 },
        { hour: at(shortDate, 0, "11:00"), opens: 0, answers: 0 },
        { hour: at(shortDate, 0, "12:00"), opens: 1, answers: 0 },
        { hour: at(shortDate, 0, "13:00"), opens: 0, answers: 0 },
      ]),
      error ? why(error) : JSON.stringify(got),
    );
  }

  // --- admin_users ---------------------------------------------------------------------------------
  {
    const { data, error } = await boss.client.rpc("admin_users");
    const list = Array.isArray(data) ? data : [];
    const find = (person) => list.find((entry) => entry.user_id === person.id);
    check(
      "admin_users() has each person's Midweek Mix answers and previews heard, all time",
      !error && find(Ann)?.mix_answers === 3 && find(Ann)?.mix_listens === 1 && find(Dan)?.mix_answers === 1 && find(Dan)?.mix_listens === 2,
      error ? why(error) : JSON.stringify({ ann: find(Ann) && [find(Ann).mix_answers, find(Ann).mix_listens], dan: find(Dan) && [find(Dan).mix_answers, find(Dan).mix_listens] }),
    );
    check("...and 0 for someone with none", find(Kim)?.mix_answers === 0 && find(Kim)?.mix_listens === 0, JSON.stringify(find(Kim)));
    const columns =
      "activity_score,comments,created_at,display_name,eligible_picked,eligible_reveals,first_reveal_picked,friends,golden_given,golden_received,groups,last_seen_at,likes,mix_answers,mix_listens,picks,playbacks,recent_picked,recent_reveals,reveals_since_pick,sign_up_method,spotify_opens,streak,tracked_opened,tracked_picks,user_id,visits_30d,visits_7d";
    check("...keeping every other column", Boolean(find(Ann)) && Object.keys(find(Ann)).sort().join() === columns, JSON.stringify(find(Ann) && Object.keys(find(Ann)).sort()));
  }

  // --- Deleted accounts ---------------------------------------------------------------------------
  {
    const eligibleBefore = rowFor(await prompts(), pFull)?.eligible;
    await deletePerson(Gus);
    const row = rowFor(await prompts(), pFull);
    check(
      "Deleting an account deletes its opens, and takes them out of the figures (opened, viewers who opened, views, eligible)",
      none(await stored("mix_opens", { user_id: Gus.id })) &&
        row?.opened === 6 && row?.viewers_who_opened === 5 && row?.views === 7 && typeof eligibleBefore === "number" && row.eligible === eligibleBefore - 1,
      JSON.stringify(row && { opened: row.opened, viewers: row.viewers_who_opened, views: row.views, eligible: row.eligible, eligibleBefore }),
    );
  }
  {
    await deletePerson(Dan);
    const row = rowFor(await prompts(), pFull);
    check(
      "Deleting an account deletes its listens, Spotify taps and answers, and listens of its answers",
      none(await stored("mix_listens", { user_id: Dan.id })) && none(await stored("mix_spotify_open_days", { user_id: Dan.id })) &&
        none(await stored("mix_listens", { answer_id: answerOf.DanFull })),
    );
    check(
      "...and takes its answers, comments, listens and Spotify taps out of the figures",
      row?.answers === 3 && row?.answers_day_3 === 0 && row?.answers_day_4 === 1 && row?.comments === 2 && row?.commenters === 2 && row?.listens === 2 && row?.spotify_opens === 5 && row?.opened === 5,
      JSON.stringify(row && { answers: row.answers, day3: row.answers_day_3, day4: row.answers_day_4, comments: row.comments, commenters: row.commenters, listens: row.listens, spotify: row.spotify_opens, opened: row.opened }),
    );
  }
}

// The Midweek Mix prompt schedule (docs: the mix-schedule spec): a prompt is a
// draft until an admin confirms it (mix_prompts.confirmed), and a draft is
// never released, whatever its date. admin_mix_schedule() gives admins this
// week and the next 8, and admin_save_mix_draft, admin_confirm_mix_prompt and
// admin_unconfirm_mix_prompt are the only way to change them through the API.
//
// It reuses whoCanSeeWhat()'s Sam, friend, group-mate and stranger, and
// adminFigures()'s Boss (an admin, whose friend and group-mate are
// whoCanSeeWhat()'s). The group-mate is made an admin for a moment, to check
// that any admin may change another's prompt.
//
// The test project is shared, so nothing here ever becomes anyone's current
// mix. What needs a new prompt uses an upcoming week nobody has written for (or
// this week, for a draft only, removed at once), and the rest uses prompts filed under free Tuesdays from 1996 to 2015, as
// one already stored is judged by its own times. They're removed in cleanUp.
async function mixSchedule(seeing, figures) {
  console.log("\nMidweek Mix prompt schedule");
  try {
    await mixScheduleChecks(seeing, figures);
  } catch (error) {
    check("The prompt schedule checks ran to the end", false, error.message);
  } finally {
    await admin.from("admins").delete().eq("user_id", seeing.groupMate.id);
  }
}

async function mixScheduleChecks({ sam, friend, groupMate: mate, stranger }, { boss }) {
  const WEEK = 7 * DAY;
  const HOUR = 60 * 60 * 1000;
  const MINUTE = 60 * 1000;
  const iso = (time) => new Date(time).toISOString();
  const dayOf = (time) => iso(time).slice(0, 10);
  const daysAfter = (date, days) => dayOf(Date.parse(`${date}T00:00:00Z`) + days * DAY);
  const text = (label) => `${TEST_PROMPT_PREFIX} ${runId} schedule ${label}`;
  const why = (error) => (error ? `${error.code}: ${error.message}` : "it worked");
  // Brisbane is always UTC+10: Tuesday 00:00:00 to Friday 23:59:59.
  const opensOf = (date) => Date.parse(`${date}T00:00:00+10:00`);
  const closesOf = (date) => opensOf(date) + 4 * DAY - 1000;
  const hasTimes = (row, opens, closes) => Boolean(row) && Date.parse(row.opens_at) === opens && Date.parse(row.closes_at) === closes;

  const save = (person, date, prompt) => person.client.rpc("admin_save_mix_draft", { p_opens_on: date, p_prompt: prompt });
  const confirm = (person, date, prompt) => person.client.rpc("admin_confirm_mix_prompt", { p_opens_on: date, p_prompt: prompt });
  const unconfirm = (person, date) => person.client.rpc("admin_unconfirm_mix_prompt", { p_opens_on: date });
  const schedule = async () => {
    const { data, error } = await boss.client.rpc("admin_mix_schedule");
    return { rows: Array.isArray(data) ? data : [], error };
  };
  const inSchedule = async (date) => (await schedule()).rows.find((row) => row.opens_on === date);

  // What's really stored for a date, read as the server (null if nothing is).
  // Prompts of this run are noted, to be removed at the end.
  const COLUMNS = "id, opens_on, prompt, opens_at, closes_at, confirmed";
  const stored = async (date) => {
    const { data } = await admin.from("mix_prompts").select(COLUMNS).eq("opens_on", date).maybeSingle();
    if (data?.prompt.startsWith(`${TEST_PROMPT_PREFIX} ${runId}`) && !createdPromptIds.includes(data.id)) createdPromptIds.push(data.id);
    return data;
  };
  const isStored = async (date, prompt, confirmed) => {
    const row = await stored(date);
    return row?.prompt === prompt && row.confirmed === confirmed;
  };
  const add = async (date, label, changes = {}) => {
    const { data: made, error } = await admin.from("mix_prompts").insert({ opens_on: date, prompt: text(label), ...changes }).select("id").maybeSingle();
    if (made) createdPromptIds.push(made.id); // noted here too, so it's removed even if stored() can't read it
    const row = await stored(date);
    check(`(Set-up) The "${label}" prompt is added`, !error && Boolean(row), why(error));
    return { date, id: row?.id ?? randomUUID(), prompt: text(label) };
  };

  // Free Tuesdays from 1996 to 2015, in order, from a random one on.
  const { data: usedDates } = await admin.from("mix_prompts").select("opens_on");
  const used = new Set((usedDates ?? []).map((row) => row.opens_on));
  const freeTuesdays = Array.from({ length: 1000 }, (_, index) => dayOf(Date.UTC(1996, 0, 2) + index * WEEK)).filter((date) => !used.has(date));
  freeTuesdays.splice(0, randomBytes(2).readUInt16BE() % (freeTuesdays.length - 40));
  const nextTuesday = () => freeTuesdays.shift();

  // The latest Tuesday on or before today, in Brisbane.
  const today = dayOf(serverNow() + 10 * HOUR);
  const thisTuesday = daysAfter(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 5) % 7));

  const signedIn = [
    ["an admin", boss],
    ["Sam", sam],
    ["a friend", friend],
    ["a group-mate", mate],
    ["a stranger", stranger],
  ];
  // Who can read a prompt through the API, by its ID or its date.
  const readers = async ({ id, date }) => {
    const who = [];
    for (const [name, client] of [...signedIn.map(([label, person]) => [label, person.client]), ["a logged-out visitor", loggedOut]]) {
      const byId = await client.from("mix_prompts").select("id").eq("id", id);
      const byDate = await client.from("mix_prompts").select("id").eq("opens_on", date);
      if (byId.data?.length || byDate.data?.length) who.push(name);
    }
    return who.join(", ");
  };
  const NOBODY = "";
  const EVERYONE_SIGNED_IN = signedIn.map(([name]) => name).join(", ");

  // --- Confirmed unless it says otherwise ------------------------------------------------------
  {
    const plain = await add(nextTuesday(), "added by hand");
    check("A prompt added by hand is confirmed unless it says otherwise", (await stored(plain.date))?.confirmed === true);
  }

  // A draft whose opening time has passed, but not its closing time.
  const lateDate = nextTuesday();
  const late = await add(lateDate, "late", { opens_at: iso(opensOf(lateDate)), closes_at: iso(serverNow() + DAY), confirmed: false });
  const lateTimes = await stored(late.date);

  // --- Only for admins ---------------------------------------------------------------------------
  for (const [name, args] of [
    ["admin_mix_schedule", undefined],
    ["admin_save_mix_draft", { p_opens_on: late.date, p_prompt: text("hacked") }],
    ["admin_confirm_mix_prompt", { p_opens_on: late.date, p_prompt: text("hacked") }],
    ["admin_unconfirm_mix_prompt", { p_opens_on: late.date }],
  ]) {
    const answered = [];
    for (const [who, client] of [
      ["a stranger", stranger.client],
      ["an admin's friend", friend.client],
      ["an admin's group-mate", mate.client],
      ["a logged-in non-admin", sam.client],
      ["a logged-out visitor", loggedOut],
    ]) {
      const { error } = await client.rpc(name, args);
      if (error?.code !== "42501") answered.push(`${who}: ${why(error)}`);
    }
    check(
      `${name}() is refused (42501) for strangers, friends and group-mates of an admin, other logged-in people and logged-out visitors`,
      answered.length === 0,
      answered.join("; "),
    );
  }
  check("...and none of them changed the prompt", await isStored(late.date, late.prompt, false), JSON.stringify(await stored(late.date)));

  // --- Nobody writes to the table directly, admins included ------------------------------------------
  {
    const allowed = [];
    const spare = nextTuesday();
    for (const [who, client] of [...signedIn.map(([label, person]) => [label, person.client]), ["a logged-out visitor", loggedOut]]) {
      await client.from("mix_prompts").update({ confirmed: true }).eq("id", late.id);
      await client.from("mix_prompts").update({ prompt: text("hacked") }).eq("opens_on", late.date);
      await client.from("mix_prompts").delete().eq("id", late.id);
      await client.from("mix_prompts").insert({ opens_on: spare, prompt: text("hacked"), confirmed: false });
      if (!(await isStored(late.date, late.prompt, false)) || (await stored(spare))) allowed.push(who);
    }
    check("Nobody can confirm, change, delete or add a prompt directly, admins included", allowed.length === 0, allowed.join(", "));
  }

  // --- The schedule ------------------------------------------------------------------------------------
  const { rows: weeks, error: scheduleError } = await schedule();
  check(
    "admin_mix_schedule() gives an admin 9 weeks, soonest first: this week's Tuesday (Brisbane), then the next 8",
    !scheduleError && isDeepStrictEqual(weeks.map((row) => row.opens_on), Array.from({ length: 9 }, (_, index) => daysAfter(thisTuesday, 7 * index))),
    scheduleError ? why(scheduleError) : JSON.stringify(weeks.map((row) => row.opens_on)),
  );
  check(
    "...each with only its date, times, prompt and whether it's confirmed",
    weeks.length > 0 && weeks.every((row) => Object.keys(row).sort().join() === "closes_at,confirmed,opens_at,opens_on,prompt"),
    JSON.stringify(weeks[0]),
  );
  {
    const wrong = [];
    for (const row of weeks) {
      const kept = await stored(row.opens_on);
      const right = kept
        ? row.prompt === kept.prompt && row.confirmed === kept.confirmed && hasTimes(row, Date.parse(kept.opens_at), Date.parse(kept.closes_at))
        : row.prompt === null && row.confirmed === false && hasTimes(row, opensOf(row.opens_on), closesOf(row.opens_on));
      if (!right) wrong.push(row.opens_on);
    }
    check(
      "...a week with a prompt as it's stored, and one without as an empty draft from Tuesday 00:00:00 to Friday 23:59:59, Brisbane time",
      weeks.length === 9 && wrong.length === 0,
      wrong.join(", ") || `${weeks.length} weeks`,
    );
  }

  // --- A new draft for this week --------------------------------------------------------------------------
  // Only ever a draft, as a confirmed one would be everyone's current mix, and
  // removed at once.
  {
    const closes = closesOf(thisTuesday);
    if (used.has(thisTuesday)) {
      console.log("  Skipped: saving a new draft for this week, as this week already has a prompt.");
    } else if (Math.abs(serverNow() - closes) < MINUTE) {
      console.log("  Skipped: saving a new draft for this week, as it's closing about now.");
    } else {
      const open = serverNow() < closes;
      const { error } = await save(boss, thisTuesday, text("this week"));
      const row = await stored(thisTuesday);
      if (row && createdPromptIds.includes(row.id)) {
        await removePrompts([row.id]);
        createdPromptIds.splice(createdPromptIds.indexOf(row.id), 1);
      }
      if (open) {
        check(
          "A new draft can be saved for this week after its Tuesday has started, until it closes on Friday",
          !error && row?.prompt === text("this week") && row.confirmed === false && hasTimes(row, opensOf(thisTuesday), closes),
          error ? why(error) : JSON.stringify(row),
        );
      } else {
        check("A new draft for this week is refused (55000) once it has closed on Friday", error?.code === "55000" && !row, why(error));
      }
    }
  }

  // --- A new prompt, from nothing to confirmed and back ---------------------------------------------------
  // The furthest week nobody has written for (never this week's, which would open).
  const free = weeks.slice(1).filter((row) => row.prompt === null).at(-1)?.opens_on;
  if (weeks.length === 9 && !free) {
    console.log("  Skipped: adding, confirming and moving back a new prompt, as the next 8 weeks all have one already.");
  }
  if (free) {
    {
      const { error } = await unconfirm(boss, free);
      check("Moving a week with no prompt back to draft does nothing, without an error", !error && !(await stored(free)), why(error));
    }
    {
      const { error } = await save(boss, free, text("first idea"));
      const row = await inSchedule(free);
      check(
        "An admin can save a draft for a week with no prompt",
        !error && row?.prompt === text("first idea") && row.confirmed === false && (await isStored(free, text("first idea"), false)),
        error ? why(error) : JSON.stringify(row),
      );
      check("...which keeps its week's Tuesday to Friday times", hasTimes(row, opensOf(free), closesOf(free)), JSON.stringify(row));
    }
    const draft = { date: free, id: (await stored(free))?.id ?? randomUUID() };
    check("...and which nobody can read through the API, admins included", Boolean(await stored(free)) && (await readers(draft)) === NOBODY, await readers(draft));
    {
      const { error } = await unconfirm(boss, free);
      check("Moving a draft back to draft does nothing, without an error", !error && (await isStored(free, text("first idea"), false)), why(error));
    }

    const { error: adminError } = await admin.from("admins").insert({ user_id: mate.id });
    check("(Set-up) The group-mate is an admin for a moment", !adminError, adminError?.message);
    {
      const { error } = await save(mate, free, text("second idea"));
      check("Another admin can save over the draft: the last save wins", !error && (await isStored(free, text("second idea"), false)), why(error));
    }
    {
      const { error } = await confirm(mate, free, text("final"));
      const row = await stored(free);
      check("Confirming saves the words given and confirms them in one step", !error && row?.prompt === text("final") && row.confirmed === true, error ? why(error) : JSON.stringify(row));
      check("...without changing when it opens or closes", hasTimes(row, opensOf(free), closesOf(free)), JSON.stringify(row));
      check("...and the schedule shows it confirmed", isDeepStrictEqual([(await inSchedule(free))?.prompt, (await inSchedule(free))?.confirmed], [text("final"), true]));
    }
    check("A confirmed prompt that hasn't opened can't be read by anyone, admins included", (await isStored(free, text("final"), true)) && (await readers(draft)) === NOBODY, await readers(draft));
    {
      const { error } = await save(boss, free, text("too late"));
      check("Saving a draft over a prompt someone has just confirmed is refused (55000), and its words stay", error?.code === "55000" && (await isStored(free, text("final"), true)), why(error));
      const clearing = await save(boss, free, "");
      check("...and so is clearing it", clearing.error?.code === "55000" && (await isStored(free, text("final"), true)), why(clearing.error));
    }
    {
      const { error } = await confirm(boss, free, text("other words"));
      check("Confirming a confirmed week with other words is refused (55000), and its words stay", error?.code === "55000" && (await isStored(free, text("final"), true)), why(error));
      const before = await stored(free);
      const same = await confirm(boss, free, text("final"));
      check("...but with the same words nothing changes, without an error", !same.error && Boolean(before) && isDeepStrictEqual(await stored(free), before), why(same.error));
    }
    {
      const { error } = await unconfirm(boss, free);
      check("Any admin can move a confirmed prompt back to draft before it opens, keeping its words", !error && (await isStored(free, text("final"), false)), why(error));
    }
    await admin.from("admins").delete().eq("user_id", mate.id);

    // What the words may be.
    const longest = (() => {
      const start = text("long 😀");
      return start + "😀".repeat(200 - [...start].length);
    })();
    for (const [what, change] of [["saved", save], ["confirmed", confirm]]) {
      const { error } = await change(boss, free, `${longest}x`);
      check(`A prompt of 201 characters can't be ${what} (22023)`, error?.code === "22023" && (await isStored(free, text("final"), false)), why(error));
    }
    for (const [what, words] of [["empty", ""], ["only spaces", "   "], ["only spaces and line breaks", " \n \r\n "]]) {
      const { error } = await confirm(boss, free, words);
      check(`A prompt that's ${what} can't be confirmed (22023)`, error?.code === "22023" && (await isStored(free, text("final"), false)), why(error));
    }
    {
      const { error } = await save(boss, free, longest);
      check("A prompt of exactly 200 characters can be saved, an emoji counting as one", !error && (await isStored(free, longest, false)), why(error));
    }
    for (const [what, words] of [["an empty prompt", ""], ["only spaces and line breaks", " \n \r\n "]]) {
      await save(boss, free, text("to clear"));
      const wasThere = await isStored(free, text("to clear"), false);
      const { error } = await save(boss, free, words);
      const row = await inSchedule(free);
      check(`Saving ${what} clears the week's draft`, wasThere && !error && row?.prompt === null && row.confirmed === false, error ? why(error) : JSON.stringify(row));
    }
    {
      const { error } = await confirm(boss, free, text("straight away"));
      check("A week with no draft can be confirmed straight away", !error && (await isStored(free, text("straight away"), true)), why(error));
      check("...and opens and closes at its week's usual times", hasTimes(await stored(free), opensOf(free), closesOf(free)), JSON.stringify(await stored(free)));
      await unconfirm(boss, free);
      await save(boss, free, "");
    }

    // A stored prompt with times of its own.
    if (!(await stored(free))) {
      const opens = opensOf(free) + 5 * HOUR;
      await add(free, "own times", { opens_at: iso(opens), closes_at: iso(opens + 10 * MINUTE), confirmed: false });
      const row = await inSchedule(free);
      check("A week whose prompt has times of its own shows those", row?.prompt === text("own times") && hasTimes(row, opens, opens + 10 * MINUTE), JSON.stringify(row));
      await save(boss, free, text("own times, reworded"));
      const reworded = await stored(free);
      check("...and keeps them when its words change", reworded?.prompt === text("own times, reworded") && hasTimes(reworded, opens, opens + 10 * MINUTE), JSON.stringify(reworded));
    }
  }

  // --- Dates that aren't allowed --------------------------------------------------------------------------
  {
    const unused = async (from, step) => {
      let date = from;
      while (await stored(date)) date = daysAfter(date, step);
      return date;
    };
    for (const [what, date] of [
      ["a Wednesday", daysAfter(thisTuesday, 8)],
      ["a Monday", daysAfter(thisTuesday, 13)],
      ["a Tuesday before this week", await unused(daysAfter(thisTuesday, -7), -7)],
      ["a Tuesday after the 9 weeks", await unused(daysAfter(thisTuesday, 63), 7)],
    ]) {
      const saved = await save(boss, date, text("wrong date"));
      const confirmed = await confirm(boss, date, text("wrong date"));
      check(
        `A new prompt for ${what} is refused (22023), as a draft or confirmed`,
        saved.error?.code === "22023" && confirmed.error?.code === "22023" && !(await stored(date)),
        `${why(saved.error)}; ${why(confirmed.error)}`,
      );
    }
    const { error } = await unconfirm(boss, daysAfter(thisTuesday, 8));
    check("...and a Wednesday can't be moved back to draft either (22023)", error?.code === "22023", why(error));
  }

  // --- A draft past its opening time ------------------------------------------------------------------------
  const song = {
    spotify_track_id: `MixS${runId}Song`,
    track_name: "Mix schedule song",
    artist_name: "Mix schedule artist",
    album_name: "Mix schedule album",
    album_art_url: "https://i.scdn.co/image/mixschedule",
    spotify_url: `https://open.spotify.com/track/MixS${runId}Song`,
  };
  // Nobody can read a table that isn't there either, so each of these also
  // checks that the draft is stored as one.
  const isDraft = async ({ date, prompt }) => isStored(date, prompt, false);
  const answer = async (person, { id }) => (await person.client.from("mix_answers").insert({ prompt_id: id, ...song })).error;
  const rowsFor = async (table, { id }) => (await admin.from(table).select("user_id").eq("prompt_id", id)).data ?? [];
  const inFigures = async ({ id }) => {
    const { data, error } = await boss.client.rpc("admin_mix_prompts");
    return error ? `${error.code}` : (data ?? []).some((row) => row.prompt_id === id);
  };

  check("A draft past its opening time can't be read by anyone, admins included", (await isDraft(late)) && (await readers(late)) === NOBODY, await readers(late));
  {
    const errors = [await answer(sam, late), await answer(friend, late), await answer(mate, late), await answer(stranger, late), await answer(boss, late)];
    check(
      "...or answered by anyone (42501)",
      (await isDraft(late)) && errors.every((error) => error?.code === "42501") && (await rowsFor("mix_answers", late)).length === 0,
      errors.map(why).join("; "),
    );
  }
  {
    const { error } = await friend.client.rpc("record_mix_open", { p_prompt_id: late.id });
    check("...and opening it records nothing, without an error", (await isDraft(late)) && !error && (await rowsFor("mix_opens", late)).length === 0, why(error));
  }
  check("...and it isn't in admin_mix_prompts()", (await isDraft(late)) && (await inFigures(late)) === false);
  {
    const { error } = await save(boss, late.date, text("late, reworded"));
    check("...but until it closes an admin can still change it", !error && (await isStored(late.date, text("late, reworded"), false)), why(error));
  }

  // --- Confirming late ------------------------------------------------------------------------------------------
  {
    const { error } = await confirm(boss, late.date, text("late, confirmed"));
    const row = await stored(late.date);
    check("A draft can be confirmed after its opening time, until it closes", !error && row?.prompt === text("late, confirmed") && row.confirmed === true, error ? why(error) : JSON.stringify(row));
    check(
      "...keeping when it opened and when it closes",
      Boolean(lateTimes) && hasTimes(row, Date.parse(lateTimes.opens_at), Date.parse(lateTimes.closes_at)) && row.confirmed === true,
      JSON.stringify(row),
    );
    check("...and it's live at once: anyone signed in can read it, and nobody logged out", (await isStored(late.date, text("late, confirmed"), true)) && (await readers(late)) === EVERYONE_SIGNED_IN, await readers(late));
    const answered = await answer(sam, late);
    const opened = await friend.client.rpc("record_mix_open", { p_prompt_id: late.id });
    check(
      "...answer it, and have their opens recorded",
      row?.confirmed === true && !answered && !opened.error && (await rowsFor("mix_answers", late)).length === 1 && (await rowsFor("mix_opens", late)).some((open) => open.user_id === friend.id),
      `${why(answered)}; ${why(opened.error)}`,
    );
    check("...and it's in admin_mix_prompts()", row?.confirmed === true && (await inFigures(late)) === true);
  }
  for (const [what, change] of [
    ["moved back to draft", () => unconfirm(boss, late.date)],
    ["saved over as a draft", () => save(boss, late.date, text("too late"))],
    ["cleared", () => save(boss, late.date, "")],
    ["confirmed with other words", () => confirm(boss, late.date, text("too late"))],
  ]) {
    const { error } = await change();
    check(`Once it's open, a prompt can't be ${what} (55000)`, error?.code === "55000" && (await isStored(late.date, text("late, confirmed"), true)), why(error));
  }

  // --- Closed ------------------------------------------------------------------------------------------------------
  const missed = await add(nextTuesday(), "missed", { confirmed: false });
  for (const [what, change] of [
    ["saved", () => save(boss, missed.date, text("too late"))],
    ["cleared", () => save(boss, missed.date, "")],
    ["confirmed", () => confirm(boss, missed.date, missed.prompt)],
  ]) {
    const { error } = await change();
    check(`A draft whose week has closed can't be ${what} (55000)`, error?.code === "55000" && (await isDraft(missed)), why(error));
  }
  check("...can't be read by anyone, admins included", (await isDraft(missed)) && (await readers(missed)) === NOBODY, await readers(missed));
  {
    const { data, error } = await boss.client.rpc("admin_mix_timeline", { p_prompt_id: missed.id });
    check(
      "...and isn't in admin_mix_prompts() or admin_mix_timeline()",
      (await isDraft(missed)) && (await inFigures(missed)) === false && !error && data?.length === 0,
      error ? why(error) : `${data?.length} hours`,
    );
  }
  const closed = await add(nextTuesday(), "closed", { confirmed: true });
  for (const [what, change] of [
    ["moved back to draft", () => unconfirm(boss, closed.date)],
    ["saved over", () => save(boss, closed.date, text("too late"))],
    ["confirmed with other words", () => confirm(boss, closed.date, text("too late"))],
  ]) {
    const { error } = await change();
    check(`A confirmed prompt that has closed can't be ${what} (55000)`, error?.code === "55000" && (await isStored(closed.date, closed.prompt, true)), why(error));
  }

  // --- A stored prompt goes by its own times, whatever its date -------------------------------------------------------
  {
    const unopened = await add(nextTuesday(), "opens in 2090", { opens_at: "2090-01-02T14:00:00Z", closes_at: "2090-01-05T13:59:59Z", confirmed: true });
    const back = await unconfirm(boss, unopened.date);
    const isBack = await isDraft(unopened);
    const again = await confirm(boss, unopened.date, text("opens in 2090, reworded"));
    check(
      "A prompt filed under an old date that hasn't opened yet can be moved back to draft and confirmed again",
      !back.error && isBack && !again.error && (await isStored(unopened.date, text("opens in 2090, reworded"), true)),
      `${why(back.error)}; ${why(again.error)}`,
    );
  }
}

async function notifications() {
  console.log("\nNotifications");
  const ann = await createTestPerson("Ann");
  const ben = await createTestPerson("Ben");
  // A device as a browser describes it: an address at a real notification
  // service, and keys (a real P-256 public key, and 16 random bytes).
  const device = (label) => ({
    p_endpoint: `https://fcm.googleapis.com/fcm/send/radia-db-test-${runId}-${label}`,
    p_p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
    p_auth: randomBytes(16).toString("base64url"),
  });
  const owner = async (endpoint) =>
    (await admin.from("push_subscriptions").select("user_id").eq("endpoint", endpoint).maybeSingle()).data?.user_id ?? null;
  const switchesOf = async (person) =>
    (await admin.from("notification_settings").select("*").eq("user_id", person.id).maybeSingle()).data;

  const phone = device("phone");
  {
    const { error } = await ann.client.rpc("save_push_subscription", phone);
    check("People can turn notifications on for a device", !error && (await owner(phone.p_endpoint)) === ann.id, error?.message);
  }
  {
    const fake = await ann.client.rpc("save_push_subscription", { ...device("x"), p_endpoint: "https://example.com/push/1" });
    const plain = await ann.client.rpc("save_push_subscription", {
      ...device("y"),
      p_endpoint: "http://fcm.googleapis.com/fcm/send/1",
    });
    check("Only real notification services are accepted (so nothing goes anywhere else)", Boolean(fake.error) && Boolean(plain.error));
  }
  {
    const { error } = await ann.client.rpc("save_push_subscription", { ...device("z"), p_p256dh: "not-a-key" });
    check("Badly formed keys are refused", Boolean(error));
  }
  {
    const mine = await ann.client.from("push_subscriptions").select("endpoint");
    const theirs = await ben.client.from("push_subscriptions").select("endpoint");
    check("People see only their own devices", mine.data?.length === 1 && theirs.data?.length === 0);
  }
  {
    const insert = await ben.client.from("push_subscriptions").insert({ ...device("direct"), user_id: ben.id });
    await ben.client.from("push_subscriptions").update({ user_id: ben.id }).eq("endpoint", phone.p_endpoint);
    check(
      "Nobody can add or change devices directly",
      Boolean(insert.error) && (await owner(phone.p_endpoint)) === ann.id,
    );
  }
  {
    await ben.client.rpc("remove_push_subscription", { p_endpoint: phone.p_endpoint });
    check("Nobody can turn off someone else's device", (await owner(phone.p_endpoint)) === ann.id);
  }
  {
    const { error } = await ben.client.rpc("save_push_subscription", phone);
    check(
      "When someone else turns notifications on with the same device (a shared phone), it becomes theirs",
      !error && (await owner(phone.p_endpoint)) === ben.id,
      error?.message,
    );
  }
  {
    const { error } = await ben.client.rpc("remove_push_subscription", { p_endpoint: phone.p_endpoint });
    check("People can turn notifications off for their device", !error && (await owner(phone.p_endpoint)) === null, error?.message);
  }

  check("Every kind of notification is on until someone changes it", (await switchesOf(ann)) === null);
  {
    const { error } = await ann.client.rpc("set_notification_setting", { p_kind: "reminder", p_on: false });
    const row = await switchesOf(ann);
    check(
      "People can switch one kind off, leaving the others on",
      !error && row?.reminder === false && row.reveal === true && row.friend_request === true && row.request_accepted === true,
      error?.message,
    );
  }
  {
    await ann.client.rpc("set_notification_setting", { p_kind: "reminder", p_on: true });
    check("...and back on", (await switchesOf(ann))?.reminder === true);
  }
  {
    const { error } = await ann.client.rpc("set_notification_setting", { p_kind: "everything", p_on: false });
    check("Only the notification kinds can be switched", Boolean(error));
  }
  {
    await ann.client.rpc("set_notification_setting", { p_kind: "reveal", p_on: false });
    const seen = await ben.client.from("notification_settings").select("user_id").eq("user_id", ann.id);
    await ben.client.from("notification_settings").update({ reveal: true }).eq("user_id", ann.id);
    const own = await ann.client.from("notification_settings").select("reveal").eq("user_id", ann.id);
    check(
      "Nobody can see or change someone else's switches",
      seen.data?.length === 0 && (await switchesOf(ann))?.reveal === false && own.data?.[0]?.reveal === false,
    );
  }
  {
    const direct = await ben.client.from("notification_settings").insert({ user_id: ben.id, reminder: false });
    check("Switches can't be written directly (only through the switch function)", Boolean(direct.error));
  }
  {
    const record = await ann.client.from("sent_notifications").select("kind");
    const keys = await ann.client.rpc("notification_keys");
    const loggedOutKeys = await loggedOut.rpc("notification_keys");
    const setup = await ann.client.rpc("setup_notifications", {
      p_vapid_public_key: "x",
      p_vapid_private_key: "x",
      p_cron_secret: "x",
      p_site_url: null,
    });
    check(
      "The notification keys and the weekly record are for the app's server only",
      (Boolean(record.error) || record.data.length === 0) && Boolean(keys.error) && Boolean(loggedOutKeys.error) && Boolean(setup.error),
    );
  }
  {
    // The one-off announcements' record (sent_announcements): if anyone could
    // add a row, they could stop an announcement going out; if anyone could
    // remove one, they could make it go out again.
    const read = await ann.client.from("sent_announcements").select("announcement");
    const loggedOutRead = await loggedOut.from("sent_announcements").select("announcement");
    const add = await ann.client.from("sent_announcements").insert({ announcement: "db-rules-test" });
    const loggedOutAdd = await loggedOut.from("sent_announcements").insert({ announcement: "db-rules-test" });
    const remove = await ann.client.from("sent_announcements").delete().eq("announcement", "midweek-mix-launch").select();
    const change = await ann.client.from("sent_announcements").update({ devices: 0 }).neq("announcement", "").select();
    check(
      "The announcements' record is for the app's server only: nobody can read, add, remove or change it",
      (Boolean(read.error) || read.data.length === 0) &&
        (Boolean(loggedOutRead.error) || loggedOutRead.data.length === 0) &&
        Boolean(add.error) &&
        Boolean(loggedOutAdd.error) &&
        (Boolean(remove.error) || remove.data.length === 0) &&
        (Boolean(change.error) || change.data.length === 0),
      [read, loggedOutRead, add, loggedOutAdd, remove, change].map((result) => result.error?.code ?? "ok").join(" "),
    );
  }
  {
    const { error } = await loggedOut.rpc("save_push_subscription", device("nobody"));
    check("Logged-out visitors can't turn notifications on", Boolean(error));
  }
  {
    const leaving = await createTestPerson("Leaving");
    const laptop = device("laptop");
    await leaving.client.rpc("save_push_subscription", laptop);
    await leaving.client.rpc("set_notification_setting", { p_kind: "reveal", p_on: false });
    await deletePerson(leaving);
    check(
      "Deleting an account removes its devices and switches",
      (await owner(laptop.p_endpoint)) === null && (await switchesOf(leaving)) === null,
    );
  }
}

// The switch for comment notifications (notification_settings.comment): on
// for everyone until they turn it off, whether or not they've changed
// another switch; changed only through set_notification_setting; and only
// ever your own. It borrows the people from "Who can see what" (Sam, his
// friend, his group-mate and a stranger) rather than making more accounts,
// which would run into the test project's login rate limit. Everyone's
// switches are all back on at the end.
async function commentNotificationSwitch({ sam, friend, groupMate: mate, stranger }) {
  console.log("\nThe switch for comment notifications");
  const otherKinds = ["reminder", "reveal", "friend_request", "request_accepted"];
  const setSwitch = (person, kind, on) => person.client.rpc("set_notification_setting", { p_kind: kind, p_on: on });
  // Someone's switches as stored, read as the server (ignoring the rules).
  const stored = async (person) => {
    const { data, error } = await admin.from("notification_settings").select("*").eq("user_id", person.id).maybeSingle();
    return error ? { unreadable: error.message } : data;
  };
  // What the app's server asks before sending a comment notification: has
  // this person switched comments off? (No row means everything is on.)
  const leftOut = async (person) => {
    const { data, error } = await admin
      .from("notification_settings")
      .select("user_id")
      .eq("comment", false)
      .eq("user_id", person.id);
    return error ? `unreadable: ${error.message}` : data.length > 0;
  };
  const otherKindsOn = (row) => otherKinds.every((kind) => row?.[kind] === true);

  {
    const row = await stored(sam);
    const out = await leftOut(sam);
    check(
      "Someone who has never changed a switch gets comment notifications",
      row === null && out === false,
      JSON.stringify({ row, out }),
    );
  }
  {
    const { count, error } = await admin
      .from("notification_settings")
      .select("user_id", { count: "exact", head: true })
      .is("comment", null);
    check("No settings row, old or new, is without a comment switch", !error && count === 0, error?.message ?? `${count} without`);
  }
  {
    const { error } = await setSwitch(sam, "reminder", false);
    const row = await stored(sam);
    const out = await leftOut(sam);
    check(
      "Someone with a settings row (from switching another kind off) gets comment notifications",
      !error && row?.reminder === false && row.comment === true && out === false,
      error?.message ?? JSON.stringify({ row, out }),
    );
  }
  for (const kind of otherKinds.slice(1)) {
    const { error } = await setSwitch(sam, kind, false);
    const row = await stored(sam);
    check(
      `Switching off ${kind} leaves comment notifications on`,
      !error && row?.[kind] === false && row.comment === true,
      error?.message ?? JSON.stringify(row),
    );
  }
  {
    for (const kind of otherKinds) await setSwitch(sam, kind, true);
    const row = await stored(sam);
    check("...and switching them all back on leaves it on too", otherKindsOn(row) && row.comment === true, JSON.stringify(row));
  }
  {
    const { error } = await setSwitch(sam, "comment", false);
    const row = await stored(sam);
    const out = await leftOut(sam);
    check(
      "People can switch comment notifications off, leaving the other four on",
      !error && row?.comment === false && otherKindsOn(row) && out === true,
      error?.message ?? JSON.stringify({ row, out }),
    );
  }
  {
    const { data, error } = await sam.client.from("notification_settings").select("comment").eq("user_id", sam.id);
    check(
      "People can see their own comment switch",
      !error && data.length === 1 && data[0].comment === false,
      error?.message ?? JSON.stringify(data),
    );
  }
  {
    const direct = await sam.client.from("notification_settings").update({ comment: true }).eq("user_id", sam.id);
    check(
      "The comment switch can't be changed directly, not even your own (only through the switch function)",
      (Boolean(direct.error) || (direct.data ?? []).length === 0) && (await stored(sam))?.comment === false,
      direct.error?.message ?? JSON.stringify(await stored(sam)),
    );
  }
  for (const [who, person] of [
    ["a friend", friend],
    ["a group-mate", mate],
    ["a stranger", stranger],
  ]) {
    {
      const { data, error } = await person.client.from("notification_settings").select("user_id, comment").eq("user_id", sam.id);
      check(`${who[0].toUpperCase()}${who.slice(1)} can't see someone's comment switch`, Boolean(error) || data.length === 0, JSON.stringify(data));
    }
    {
      await person.client.from("notification_settings").update({ comment: true }).eq("user_id", sam.id);
      check(`...or change it directly (${who})`, (await stored(sam))?.comment === false, JSON.stringify(await stored(sam)));
    }
    {
      const own = await setSwitch(person, "comment", false);
      const theirs = await stored(person);
      const sams = await stored(sam);
      await setSwitch(person, "comment", true);
      check(
        `...and switching comments off as ${who} changes only their own switch`,
        !own.error && theirs?.comment === false && sams?.comment === false && (await stored(sam))?.comment === false,
        own.error?.message ?? JSON.stringify({ theirs, sams }),
      );
    }
  }
  {
    const { error } = await setSwitch(sam, "comment", true);
    const row = await stored(sam);
    const out = await leftOut(sam);
    check(
      "...and back on, still leaving the other four on",
      !error && row?.comment === true && otherKindsOn(row) && out === false,
      error?.message ?? JSON.stringify({ row, out }),
    );
  }
  {
    const before = await stored(sam);
    const tries = await Promise.all(
      ["comments", "likes", "test", "", null].map((kind) => setSwitch(sam, kind, false)),
    );
    const after = await stored(sam);
    check(
      "Unknown kinds are still refused",
      tries.every((attempt) => Boolean(attempt.error)) && isDeepStrictEqual(after, before),
      JSON.stringify(tries.map((attempt) => attempt.error?.code ?? "accepted")),
    );
  }
  {
    const { error } = await loggedOut.rpc("set_notification_setting", { p_kind: "comment", p_on: false });
    check("Logged-out visitors can't switch comment notifications", Boolean(error));
  }
}

// The Midweek Mix switch (more-notifications): notification_settings.mix, on
// by default (no row, or a row made before it existed), changed only through
// set_notification_setting('mix', …) and only for your own row. Friends,
// group-mates and strangers can't see or change it, and can't read or write
// the record of weekly notifications already sent. It borrows the people from
// "Who can see what", like commentNotificationSwitch, and leaves everyone's
// switches back on.
async function mixNotificationSwitch({ sam, friend, groupMate: mate, stranger }) {
  console.log("\nThe switch for Midweek Mix notifications");
  const otherKinds = ["reminder", "reveal", "friend_request", "request_accepted", "comment"];
  const setSwitch = (person, kind, on) => person.client.rpc("set_notification_setting", { p_kind: kind, p_on: on });
  const stored = async (person) => {
    const { data, error } = await admin.from("notification_settings").select("*").eq("user_id", person.id).maybeSingle();
    return error ? { unreadable: error.message } : data;
  };
  // What the app's server asks before sending a Midweek Mix notification.
  const leftOut = async (person) => {
    const { data, error } = await admin
      .from("notification_settings")
      .select("user_id")
      .eq("mix", false)
      .eq("user_id", person.id);
    return error ? `unreadable: ${error.message}` : data.length > 0;
  };
  const otherKindsOn = (row) => otherKinds.every((kind) => row?.[kind] === true);

  {
    const { count, error } = await admin
      .from("notification_settings")
      .select("user_id", { count: "exact", head: true })
      .is("mix", null);
    check("Every settings row, old or new, has a Midweek Mix switch", !error && count === 0, error?.message ?? `${count} without`);
  }
  {
    // Sam has a settings row already (from the comment switch's checks).
    const row = await stored(sam);
    const out = await leftOut(sam);
    check(
      "Someone with a settings row from before gets Midweek Mix notifications",
      row !== null && row?.mix === true && out === false,
      JSON.stringify({ row, out }),
    );
  }
  {
    const { error } = await setSwitch(sam, "mix", false);
    const row = await stored(sam);
    const out = await leftOut(sam);
    check(
      "People can switch Midweek Mix notifications off, leaving the other five on",
      !error && row?.mix === false && otherKindsOn(row) && out === true,
      error?.message ?? JSON.stringify({ row, out }),
    );
  }
  {
    const { data, error } = await sam.client.from("notification_settings").select("mix").eq("user_id", sam.id);
    check(
      "People can see their own Midweek Mix switch",
      !error && data.length === 1 && data[0].mix === false,
      error?.message ?? JSON.stringify(data),
    );
  }
  {
    const direct = await sam.client.from("notification_settings").update({ mix: true }).eq("user_id", sam.id);
    check(
      "The Midweek Mix switch can't be changed directly, not even your own (only through the switch function)",
      (Boolean(direct.error) || (direct.data ?? []).length === 0) && (await stored(sam))?.mix === false,
      direct.error?.message ?? JSON.stringify(await stored(sam)),
    );
  }
  for (const [who, person] of [
    ["a friend", friend],
    ["a group-mate", mate],
    ["a stranger", stranger],
  ]) {
    const Who = `${who[0].toUpperCase()}${who.slice(1)}`;
    {
      const { data, error } = await person.client.from("notification_settings").select("user_id, mix").eq("user_id", sam.id);
      check(`${Who} can't see someone's Midweek Mix switch`, Boolean(error) || data.length === 0, JSON.stringify(data));
    }
    {
      await person.client.from("notification_settings").update({ mix: true }).eq("user_id", sam.id);
      check(`...or change it directly (${who})`, (await stored(sam))?.mix === false, JSON.stringify(await stored(sam)));
    }
    {
      const own = await setSwitch(person, "mix", false);
      const theirs = await stored(person);
      const sams = await stored(sam);
      await setSwitch(person, "mix", true);
      check(
        `...and switching the Midweek Mix off as ${who} changes only their own switch`,
        !own.error && theirs?.mix === false && sams?.mix === false && (await stored(sam))?.mix === false,
        own.error?.message ?? JSON.stringify({ theirs, sams }),
      );
    }
    {
      const read = await person.client.from("sent_notifications").select("kind");
      const add = await person.client
        .from("sent_notifications")
        .insert({ kind: "reminder", reveal_at: new Date(Date.UTC(2099, 0, 4, 3)).toISOString() });
      check(
        `${Who} can't read or add to the record of notifications already sent`,
        (Boolean(read.error) || read.data.length === 0) && Boolean(add.error),
        JSON.stringify({ read: read.error?.code ?? read.data?.length, add: add.error?.code ?? "added" }),
      );
    }
  }
  {
    const read = await loggedOut.from("sent_notifications").select("kind");
    const settings = await loggedOut.from("notification_settings").select("user_id, mix").eq("user_id", sam.id);
    const { error } = await loggedOut.rpc("set_notification_setting", { p_kind: "mix", p_on: true });
    check(
      "Logged-out visitors can't read the switches or the record, or switch Midweek Mix notifications",
      (Boolean(read.error) || read.data.length === 0) &&
        (Boolean(settings.error) || settings.data.length === 0) &&
        Boolean(error) &&
        (await stored(sam))?.mix === false,
    );
  }
  {
    const { error } = await setSwitch(sam, "mix", true);
    const row = await stored(sam);
    const out = await leftOut(sam);
    check(
      "...and back on, still leaving the other five on",
      !error && row?.mix === true && otherKindsOn(row) && out === false,
      error?.message ?? JSON.stringify({ row, out }),
    );
  }
}

// Account preferences (profiles.preferences): a JSON object, {} by default,
// that only its owner can read or change, and only through my_preferences()
// and set_my_preference(key, value). Friends, group-mates and strangers can't
// read the column, and every other profile column stays as readable as before.
// It borrows the people from "Who can see what" (Sam, his friend, his
// group-mate and a stranger) rather than making more accounts, which would
// run into the test project's login rate limit.
async function preferences({ sam: holder, friend, groupMate: mate, stranger }) {
  console.log("\nAccount preferences");
  const holderName = await actualName(holder.id);

  // What's really stored, read as the server (ignoring the rules).
  const storedPreferences = async (person) => {
    const { data, error } = await admin.from("profiles").select("preferences").eq("id", person.id).maybeSingle();
    return error ? { unreadable: error.message } : data?.preferences;
  };
  const mine = async (person) => {
    const { data, error } = await person.client.rpc("my_preferences");
    return error ? { unreadable: error.message } : data;
  };
  const setMine = (person, key, value) => person.client.rpc("set_my_preference", { key, value });
  const same = (actual, expected) => isDeepStrictEqual(actual, expected);

  {
    check("A new account's preferences start as {}", same(await storedPreferences(holder), {}), JSON.stringify(await storedPreferences(holder)));
    const { count, error } = await admin.from("profiles").select("id", { count: "exact", head: true }).is("preferences", null);
    check("No account, old or new, is without preferences", !error && count === 0, error?.message ?? `${count} without`);
    check("The owner reads their own preferences ({} to start with)", same(await mine(holder), {}), JSON.stringify(await mine(holder)));
  }
  {
    const { data, error } = await setMine(holder, "notificationsSetup", "done");
    check(
      "The owner can set a preference, and gets the new preferences back",
      !error && same(data, { notificationsSetup: "done" }),
      error?.message ?? JSON.stringify(data),
    );
    check("...which is what they read back", same(await mine(holder), { notificationsSetup: "done" }), JSON.stringify(await mine(holder)));
    check("...and what's stored", same(await storedPreferences(holder), { notificationsSetup: "done" }));
  }
  {
    const { data, error } = await setMine(holder, "theme", "dark");
    check(
      "Setting another key keeps the ones already there",
      !error && same(data, { notificationsSetup: "done", theme: "dark" }),
      error?.message ?? JSON.stringify(data),
    );
    const again = await setMine(holder, "notificationsSetup", "done");
    check(
      "Saving the same value twice is fine",
      !again.error && same(again.data, { notificationsSetup: "done", theme: "dark" }),
      again.error?.message ?? JSON.stringify(again.data),
    );
    const replaced = await setMine(holder, "notificationsSetup", "declined");
    check(
      "Saving a different value replaces it, and keeps the other keys",
      !replaced.error && same(await storedPreferences(holder), { notificationsSetup: "declined", theme: "dark" }),
      replaced.error?.message ?? JSON.stringify(await storedPreferences(holder)),
    );
    const back = await setMine(holder, "notificationsSetup", "done");
    check(
      "...and back again",
      !back.error && same(await storedPreferences(holder), { notificationsSetup: "done", theme: "dark" }),
      back.error?.message ?? JSON.stringify(await storedPreferences(holder)),
    );
  }

  const holderNow = { notificationsSetup: "done", theme: "dark" };
  const otherColumns = "id, display_name, avatar_url, created_at";
  for (const [who, person, seesProfile] of [
    ["a friend", friend, true],
    ["a group-mate", mate, true],
    ["a stranger", stranger, false],
  ]) {
    {
      const { data, error } = await person.client.from("profiles").select("preferences").eq("id", holder.id);
      check(
        `Selecting someone's preferences from profiles is refused for ${who}`,
        Boolean(error) || (data ?? []).every((row) => row.preferences === undefined),
        JSON.stringify(data),
      );
    }
    {
      const { data, error } = await person.client.from("profiles").select("*").eq("id", holder.id);
      check(
        `...and selecting every column doesn't reveal them to ${who}`,
        Boolean(error) || (data ?? []).every((row) => !("preferences" in row)),
        JSON.stringify(data),
      );
    }
    {
      const { data, error } = await person.client.from("profiles").select(otherColumns).eq("id", holder.id);
      if (seesProfile) {
        check(
          `...but ${who} can still select the other profile columns`,
          !error && data.length === 1 && data[0].display_name === holderName && data[0].id === holder.id,
          error?.message ?? JSON.stringify(data),
        );
      } else {
        check(`...and ${who} still can't see the profile at all, as before`, !error && data.length === 0, error?.message ?? JSON.stringify(data));
      }
    }
    {
      const theirs = await mine(person);
      check(`my_preferences gives ${who} their own preferences, never someone else's`, same(theirs, {}), JSON.stringify(theirs));
    }
    {
      await person.client.from("profiles").update({ preferences: { notificationsSetup: "declined" } }).eq("id", holder.id);
      check(`${who[0].toUpperCase()}${who.slice(1)} can't change someone's preferences through profiles`, same(await storedPreferences(holder), holderNow));
    }
    {
      const { error } = await setMine(person, "notificationsSetup", "declined");
      check(
        `set_my_preference from ${who} changes only their own preferences`,
        !error && same(await storedPreferences(holder), holderNow) && same(await storedPreferences(person), { notificationsSetup: "declined" }),
        error?.message ?? JSON.stringify(await storedPreferences(person)),
      );
    }
  }
  {
    const { data: own, error } = await holder.client.from("profiles").select(otherColumns).eq("id", holder.id);
    check("The owner can still select the other columns of their own profile", !error && own.length === 1, error?.message);
  }
  {
    // The column is hidden, so asking for every column at once is refused,
    // the owner included.
    const { data, error } = await holder.client.from("profiles").select("*").eq("id", holder.id);
    check("Selecting every column of profiles is refused, even for the owner", Boolean(error), JSON.stringify(data));
  }
  {
    const read = await loggedOut.rpc("my_preferences");
    check("Logged-out visitors can't read preferences", Boolean(read.error) || read.data === null || same(read.data, {}), JSON.stringify(read.data));
    const write = await loggedOut.rpc("set_my_preference", { key: "notificationsSetup", value: "declined" });
    check("Logged-out visitors can't set any", Boolean(write.error) && same(await storedPreferences(holder), holderNow), JSON.stringify(write.data));
    const { data, error } = await loggedOut.from("profiles").select("preferences").eq("id", holder.id);
    check("...or select them from profiles", Boolean(error) || data.length === 0, JSON.stringify(data));
    await loggedOut.from("profiles").update({ preferences: {} }).eq("id", holder.id);
    check("...or change them through profiles", same(await storedPreferences(holder), holderNow));
  }
  {
    const empty = await setMine(holder, "", "x");
    check("An empty key is refused, and nothing changes", Boolean(empty.error) && same(await storedPreferences(holder), holderNow), JSON.stringify(empty.data));
    const long = await setMine(holder, "k".repeat(65), "x");
    check("A key longer than 64 characters is refused, and nothing changes", Boolean(long.error) && same(await storedPreferences(holder), holderNow), JSON.stringify(long.data));
    const fits = await setMine(holder, "k".repeat(64), "x");
    check(
      "A key of 64 characters is allowed",
      !fits.error && same(await storedPreferences(holder), { ...holderNow, ["k".repeat(64)]: "x" }),
      fits.error?.message ?? JSON.stringify(await storedPreferences(holder)),
    );
    const before = await storedPreferences(holder);
    const huge = await setMine(holder, "big", "x".repeat(5000));
    check(
      "A change that would make the preferences larger than 4096 bytes is refused, and nothing changes",
      Boolean(huge.error) && same(await storedPreferences(holder), before) && Object.keys(before ?? {}).length === 3,
      huge.error ? JSON.stringify(await storedPreferences(holder)).slice(0, 80) : "it was saved",
    );
    const growing = await setMine(holder, "theme", "y".repeat(4100));
    check(
      "...including making an existing key's value too big",
      Boolean(growing.error) && same(await storedPreferences(holder), before) && Object.keys(before ?? {}).length === 3,
      growing.error ? "changed" : "it was saved",
    );
  }
}

// Unique display names: no two confirmed profiles share a name, ignoring
// case (unique_violation, 23505, however it's saved). A new Google account
// starts unconfirmed: its name isn't reserved, it's hidden from search and
// gets no automatic friendships until confirm_my_name. The server checks
// names with display_name_taken, and purge_unconfirmed_accounts clears away
// sign-ups that never confirmed. Every name here carries this run's runId.
async function uniqueDisplayNames() {
  console.log("\nUnique display names");
  const name = (words) => `${words} ${runId}`;
  const duplicate = (error) => error?.code === "23505";
  const profileOf = async (person) => {
    const { data } = await admin.from("profiles").select("display_name, name_confirmed").eq("id", person.id).maybeSingle();
    return data ?? null;
  };
  const rename = (person, displayName) =>
    person.client.from("profiles").update({ display_name: displayName }).eq("id", person.id).select("id");
  const confirm = (person, displayName) => person.client.rpc("confirm_my_name", { p_name: displayName });
  const googles = []; // the Google accounts made here, for the purge checks
  const google = async (label, googleName, options) => {
    const person = await createGooglePerson(label, googleName, options);
    googles.push(person);
    return person;
  };

  const holder = await createTestPerson("NameHolder", { name: name("Unique") });
  const other = await createTestPerson("NameOther", { name: name("Other") });
  const pending = await google("NamePending", name("Pending"));
  const pendingTwin = await google("NamePendingTwin", name("Pending"), { logIn: false });

  // Who starts confirmed, and who may change it.
  {
    const row = await profileOf(holder);
    check("An email account (made by the server's sign-up) starts with its name confirmed", row?.name_confirmed === true, JSON.stringify(row));
  }
  {
    const row = await profileOf(pending);
    check("A new Google account starts with its name unconfirmed", row?.name_confirmed === false, JSON.stringify(row));
  }
  {
    const one = await profileOf(pending);
    const two = await profileOf(pendingTwin);
    check(
      "Two unconfirmed Google accounts can have the same name, kept from Google",
      one?.display_name === name("Pending") && two?.display_name === name("Pending"),
      JSON.stringify([one, two]),
    );
  }
  {
    const { data, error } = await holder.client.from("profiles").select("name_confirmed").eq("id", holder.id);
    check(
      "People can read whether their own name is confirmed",
      !error && data?.length === 1 && data[0].name_confirmed === true,
      error?.message ?? JSON.stringify(data),
    );
    const { data: own, error: ownError } = await pending.client.from("profiles").select("name_confirmed").eq("id", pending.id);
    check(
      "...an unconfirmed Google account too",
      !ownError && own?.length === 1 && own[0].name_confirmed === false,
      ownError?.message ?? JSON.stringify(own),
    );
  }
  {
    await pending.client.from("profiles").update({ name_confirmed: true }).eq("id", pending.id);
    check("People can't mark their own name confirmed through the Data API", (await profileOf(pending))?.name_confirmed === false);
    await holder.client.from("profiles").update({ name_confirmed: false }).eq("id", holder.id);
    check("...or unconfirmed", (await profileOf(holder))?.name_confirmed === true);
  }
  {
    const { data } = await admin.from("friendships").select("friend_id").eq("user_id", pending.id);
    check("An unconfirmed Google account has no friends at all, the owner included", (data ?? []).length === 0, JSON.stringify(data));
  }

  // A confirmed name is taken, in any case, however the change is made.
  {
    const { data, error } = await rename(other, name("UNIQUE"));
    check(
      "Taking a name another confirmed person has, in another case, is refused with 23505",
      duplicate(error) && (await actualName(other.id)) === name("Other"),
      error?.code ?? JSON.stringify(data),
    );
  }
  {
    const { data, error } = await rename(other, name("unique"));
    check("...lower case too", duplicate(error) && (await actualName(other.id)) === name("Other"), error?.code ?? JSON.stringify(data));
  }
  {
    const { error } = await admin.from("profiles").update({ display_name: name("uNiQuE") }).eq("id", other.id);
    check("...even with the secret key", duplicate(error) && (await actualName(other.id)) === name("Other"), error?.code ?? "it was saved");
  }
  {
    const { data, error } = await admin.auth.admin.createUser({
      email: `${TEST_EMAIL_PREFIX}${runId}-nameclash@${TEST_EMAIL_DOMAIN}`,
      password: randomBytes(24).toString("base64url"),
      email_confirm: true,
      user_metadata: { display_name: name("unique") },
      app_metadata: { created_by: "radia-server" },
    });
    if (data?.user?.id) createdUserIds.push(data.user.id);
    check(
      "An email account can't be created with a name a confirmed person has (any case)",
      Boolean(error) && !data?.user,
      error?.message ?? "it made an account",
    );
  }
  {
    await createTestPerson("NameZoe", { name: name("Zoe"), logIn: false });
    const { error } = await rename(other, name("Zoë"));
    check("Accents aren't folded: Zoë doesn't clash with Zoe", !error && (await actualName(other.id)) === name("Zoë"), error?.message);
  }
  {
    const { data, error } = await rename(holder, name("Unique"));
    check("People can re-save their own name", !error && data?.length === 1, error?.message);
  }
  {
    const { data, error } = await rename(holder, name("unique"));
    check(
      "...or change only its case",
      !error && data?.length === 1 && (await actualName(holder.id)) === name("unique"),
      error?.message,
    );
  }

  // An unconfirmed name isn't taken.
  {
    const { error } = await rename(other, name("pending"));
    check(
      "A name only unconfirmed Google accounts have isn't taken: someone can switch to it",
      !error && (await actualName(other.id)) === name("pending"),
      error?.message,
    );
  }
  {
    const { error } = await confirm(pending, name("Pending"));
    const row = await profileOf(pending);
    check("Confirming a name a confirmed person has since taken is refused with 23505", duplicate(error), error?.code ?? "it was confirmed");
    check("...and the account stays unconfirmed", row?.name_confirmed === false, JSON.stringify(row));
  }
  {
    await google("NameDrifter", name("Drifter"), { logIn: false });
    let problem = null;
    try {
      await createTestPerson("NameSignsUp", { name: name("drifter"), logIn: false });
    } catch (error) {
      problem = error.message;
    }
    check("Someone can sign up with a name only an unconfirmed account has", problem === null, problem);
  }
  {
    let late = null;
    let problem = null;
    try {
      late = await google("NameLateGoogle", name("Unique"), { logIn: false });
    } catch (error) {
      problem = error.message;
    }
    const row = late ? await profileOf(late) : null;
    check(
      "A new Google account is made even when its Google name is taken, and keeps that name (for /welcome) until it confirms one",
      row?.display_name === name("Unique") && row?.name_confirmed === false,
      problem ?? JSON.stringify(row),
    );
  }

  // Freed names.
  {
    const renamer = await createTestPerson("NameRenamer", { name: name("Freed"), logIn: false });
    await admin.from("profiles").update({ display_name: name("Freed later") }).eq("id", renamer.id);
    const { error } = await rename(other, name("FREED"));
    check("A name freed by a rename can be taken by someone else", !error && (await actualName(other.id)) === name("FREED"), error?.message);
  }
  {
    const leaver = await createTestPerson("NameLeaver", { name: name("Left"), logIn: false });
    await deletePerson(leaver);
    const { error } = await rename(other, name("left"));
    check("A name freed by deleting the account can be taken by someone else", !error && (await actualName(other.id)) === name("left"), error?.message);
  }

  // display_name_taken: the server's check before an email sign-up.
  {
    await google("NameLonely", name("Lonely"), { logIn: false });
    const taken = async (p_name) => {
      const { data, error } = await admin.rpc("display_name_taken", { p_name });
      return error ? `error: ${error.message}` : data;
    };
    const answers = [await taken(name("UNIQUE")), await taken(name("unique"))];
    check("display_name_taken is true for a confirmed person's name, in any case", answers.every((answer) => answer === true), JSON.stringify(answers));
    const spaced = await taken(`  Unique   ${runId} `);
    check("...with the name's spaces tidied first", spaced === true, JSON.stringify(spaced));
    const nobody = await taken(name("Nobody has this"));
    check("...false for a name nobody has", nobody === false, JSON.stringify(nobody));
    const lonely = await taken(name("lonely"));
    check("...false for a name only an unconfirmed account has", lonely === false, JSON.stringify(lonely));
    const accents = [await taken(name("Zoe")), await taken(name("Zoé"))];
    check("...and accents aren't folded", accents[0] === true && accents[1] === false, JSON.stringify(accents));
    const { error: anonError } = await loggedOut.rpc("display_name_taken", { p_name: name("Unique") });
    const { error: signedInError } = await holder.client.rpc("display_name_taken", { p_name: name("Unique") });
    check("Logged-out visitors can't call display_name_taken", Boolean(anonError), "it answered");
    check("Signed-in people can't call display_name_taken", Boolean(signedInError), "it answered");
  }

  // confirm_my_name.
  const fresh = await google("NameFresh", name("Fresh start"));
  {
    const { error } = await confirm(fresh, name("Fresh"));
    const row = await profileOf(fresh);
    check(
      "confirm_my_name saves a free name and marks the profile confirmed",
      !error && row?.display_name === name("Fresh") && row?.name_confirmed === true,
      error?.message ?? JSON.stringify(row),
    );
  }
  {
    const { error } = await rename(other, name("FRESH"));
    check("...after which the name is taken", duplicate(error), error?.code ?? "it was saved");
  }
  {
    const { error } = await loggedOut.rpc("confirm_my_name", { p_name: name("Nobody") });
    check("Logged-out visitors can't call confirm_my_name", Boolean(error), "it answered");
  }
  {
    const first = await google("NameRaceOne", name("Racer one"));
    const second = await google("NameRaceTwo", name("Racer two"));
    const results = await Promise.all([first, second].map((person) => confirm(person, name("Photo finish"))));
    const won = results.filter((result) => !result.error).length;
    const lost = results.filter((result) => duplicate(result.error)).length;
    check(
      "Two confirmations of the same free name at once: exactly one succeeds, and the other gets 23505",
      won === 1 && lost === 1,
      JSON.stringify(results.map((result) => result.error?.code ?? "ok")),
    );
  }

  // Name search.
  {
    const hidden = await google("NameHidden", name("Hideaway"));
    const found = async () => {
      const { data, error } = await holder.client.rpc("search_people", { p_query: `hideaway ${runId}` });
      return error ? `error: ${error.message}` : data;
    };
    const before = await found();
    check("An unconfirmed Google account isn't in name search", Array.isArray(before) && before.length === 0, JSON.stringify(before));
    const { error } = await confirm(hidden, name("Hideaway"));
    const after = await found();
    check(
      "...until it confirms its name",
      !error && Array.isArray(after) && after.length === 1 && after[0].person_id === hidden.id,
      error?.message ?? JSON.stringify(after),
    );
  }

  // purge_unconfirmed_accounts.
  console.log("\nClearing away sign-ups that never confirmed their name");
  for (const [who, client] of [["Logged-out visitors", loggedOut], ["Signed-in people", holder.client]]) {
    // A long p_older_than, so even a wrongly allowed call deletes nothing.
    const { error } = await client.rpc("purge_unconfirmed_accounts", { p_older_than: "36500 days" });
    check(`${who} can't run purge_unconfirmed_accounts`, Boolean(error), "it ran");
  }
  if (IS_LIVE) {
    console.log("  (The rest is skipped on the live database: it would delete real people's unfinished sign-ups.)");
    return;
  }
  const abandoned = await google("PurgeAbandoned", name("Abandoned"), { logIn: false });
  const emailLogin = await google("PurgeEmailLogin", name("Has email login"), { logIn: false });
  await admin.auth.admin.updateUserById(emailLogin.id, { app_metadata: { provider: "google", providers: ["google", "email"] } });
  const exists = async (person) => {
    const { data } = await admin.auth.admin.getUserById(person.id);
    return Boolean(data?.user);
  };
  {
    const { data, error } = await admin.rpc("purge_unconfirmed_accounts");
    check(
      "With its default of 24 hours, purge_unconfirmed_accounts leaves an unconfirmed account made just now",
      !error && Number.isInteger(data) && (await exists(abandoned)),
      error?.message ?? JSON.stringify(data),
    );
  }
  {
    const { data, error } = await admin.rpc("purge_unconfirmed_accounts", { p_older_than: "1 hour" });
    check(
      "...as does a shorter p_older_than the account is still within",
      !error && Number.isInteger(data) && (await exists(abandoned)),
      error?.message ?? JSON.stringify(data),
    );
  }
  await new Promise((resolve) => setTimeout(resolve, 3000));
  {
    const { data: purged, error } = await admin.rpc("purge_unconfirmed_accounts", { p_older_than: "2 seconds" });
    const profile = await profileOf(abandoned);
    const { data: codes } = await admin.from("personal_codes").select("user_id").eq("user_id", abandoned.id);
    check(
      "It deletes an unconfirmed account older than p_older_than, with its profile and code",
      !error && !(await exists(abandoned)) && profile === null && (codes ?? []).length === 0,
      error?.message ?? JSON.stringify({ profile, codes }),
    );
    check("...and says how many accounts it deleted", Number.isInteger(purged) && purged >= 1, JSON.stringify(purged));
    check("It never deletes a Google account that has confirmed its name", await exists(fresh));
    check("...or an email account", await exists(holder));
    check("...or an account with an email login, even an unconfirmed one", await exists(emailLogin));
  }
  // Forget the accounts it deleted, so the tidy-up doesn't try again.
  for (const person of googles) {
    if (!(await exists(person)) && createdUserIds.includes(person.id)) {
      createdUserIds.splice(createdUserIds.indexOf(person.id), 1);
    }
  }
}

// Friend suggestions ("People you might know"): friend_suggestions(max_count)
// ranks people by 20 × mutual friends + their stored activity score, which
// refresh_activity_scores() works out (as the server or Cron only) from the
// 28 days before it runs and keeps in profiles.activity_score, a column
// nobody signed in can read or change. dismiss_friend_suggestion(target)
// hides someone from the caller's own suggestions, in
// friend_suggestion_dismissals, which only the person who dismissed can read.
//
// The candidate pool is everyone on the (shared) test project, so the checks
// look only at this run's people, and give the ones whose place matters
// enough mutual friends to rank above any stranger (a stranger's ranking is
// at most 100). Only three accounts log in: Viewer (the caller), Target
// (dismissed by Viewer) and a new Google account. Everyone else is made with
// the secret key, which also fills in their picks, comments, likes, plays and
// visits. The people who only carry a score part send Viewer a friend
// request, so they never crowd Viewer's suggestions.
async function friendSuggestions() {
  console.log("\nFriend suggestions");
  const HOUR = 60 * 60 * 1000;
  const MINUTE = 60 * 1000;
  const DISMISSALS = "friend_suggestion_dismissals";
  const brisbaneDate = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(ms);
  const daysAgo = (count) => brisbaneDate(serverNow() - count * DAY); // a Brisbane date
  const ago = (ms) => new Date(serverNow() - ms).toISOString();
  const sectionPeople = [];
  const person = async (label, options) => {
    const made = await createTestPerson(label, options);
    sectionPeople.push(made);
    return made;
  };
  const silent = (label) => person(label, { logIn: false });
  const setupProblem = (what, result) => {
    if (result?.error) throw new Error(`Couldn't set up friend suggestions (${what}): ${result.error.message}`);
  };
  const befriend = async (one, other) =>
    setupProblem(
      "friendship",
      await admin.from("friendships").insert([
        { user_id: one.id, friend_id: other.id },
        { user_id: other.id, friend_id: one.id },
      ]),
    );
  const befriendAll = async (one, others) => {
    for (const other of others) await befriend(one, other);
  };
  const unfriend = (one, other) =>
    admin
      .from("friendships")
      .delete()
      .or(`and(user_id.eq.${one.id},friend_id.eq.${other.id}),and(user_id.eq.${other.id},friend_id.eq.${one.id})`);
  // Every account is the owner's friend while the owner switch is on, which
  // would give everyone a mutual friend. This section's people aren't.
  const leaveOwner = async (people) => {
    if (!ownerId) return;
    for (const one of people) await unfriend(one, { id: ownerId });
  };

  // What's stored, read as the server.
  const storedScore = async (one) => {
    const { data, error } = await admin.from("profiles").select("activity_score, activity_score_updated_at").eq("id", one.id).maybeSingle();
    return error || !data ? { error: error?.message ?? "no profile" } : data;
  };
  const scoreOf = async (one) => {
    const row = await storedScore(one);
    return row.error ? `unreadable: ${row.error}` : row.activity_score === null ? null : Number(row.activity_score);
  };
  const storedDismissals = async (filters) => {
    let query = admin.from(DISMISSALS).select("user_id, dismissed_id");
    for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
    const { data, error } = await query;
    return error ? null : data;
  };
  const suggestionsFor = async (caller, args) => {
    const { data, error } = args === undefined ? await caller.client.rpc("friend_suggestions") : await caller.client.rpc("friend_suggestions", args);
    return error ? { error } : data;
  };
  const idsOf = (rows) => (Array.isArray(rows) ? rows.map((row) => row.user_id) : []);
  const rowFor = (rows, one) => (Array.isArray(rows) ? rows.find((row) => row.user_id === one.id) : undefined);
  const show = (rows) => (Array.isArray(rows) ? JSON.stringify(rows.map((row) => [row.display_name, row.mutual_count])) : JSON.stringify(rows));
  // A refusal for lack of permission, rather than a missing function or column.
  const refused = (error) => error?.code === "42501";
  const runRefresh = async () => {
    const { error } = await admin.rpc("refresh_activity_scores");
    return error;
  };

  console.log("Creating the people for friend suggestions…");
  const viewer = await person("SugViewer");
  const target = await person("SugTarget");
  // Viewer's friends. F1 is also friends with F2 to F7, so F1 shares six of
  // Viewer's friends (and would rank high if friends weren't left out).
  const friends = [];
  for (let i = 1; i <= 7; i += 1) friends.push(await silent(`SugF${i}`));
  const [f1] = friends;
  const first = (count) => friends.slice(0, count);
  const candA = await silent("SugA"); // 7 mutual, idle: 140
  const candB = await silent("SugB"); // 6 mutual, score 30: 150
  const candC = await silent("SugC"); // 6 mutual, score 10: 130
  const tieOne = await silent("SugTieOne"); // 5 mutual, idle: 100
  const tieTwo = await silent("SugTieTwo"); // 5 mutual, idle: 100
  const mate = await silent("SugMate"); // Viewer's group-mate, 4 mutual, idle: 80
  const extras = [];
  for (let i = 1; i <= 5; i += 1) extras.push(await silent(`SugExtra${i}`)); // 1 mutual, idle: 20
  const pendOut = await silent("SugPendOut"); // 7 mutual, Viewer asked them
  const pendIn = await silent("SugPendIn"); // 7 mutual, they asked Viewer
  const unconfirmed = await silent("SugUnconfirmed"); // 7 mutual, then unconfirmed
  const veryActive = await silent("SugVeryActive"); // no mutual friends, score 100
  const idle = await silent("SugIdle"); // no mutual friends, no activity
  const poster = await silent("SugPoster"); // old picks for the likes and comments
  // One account per score part (each sends Viewer a friend request).
  const parts = {};
  for (const label of [
    "Picks", "PickFew", "Upcoming", "JustRevealed", "Comments", "CommentsMany", "Likes", "LikesMany",
    "Plays", "PlaysMany", "Visits", "VisitsMany",
    "Seen23h", "Seen25h", "Seen71h", "Seen73h", "Seen6d23h", "Seen7d1h", "Seen27d23h", "Seen28d1h",
  ]) {
    parts[label] = await silent(`Sug${label}`);
  }
  await leaveOwner(sectionPeople);

  // Who's connected to whom.
  await befriendAll(viewer, friends);
  await befriendAll(f1, friends.slice(1));
  await befriendAll(candA, first(7));
  await befriendAll(candB, first(6));
  await befriendAll(candC, first(6));
  await befriendAll(tieOne, first(5));
  await befriendAll(tieTwo, first(5));
  await befriendAll(mate, first(4));
  for (const extra of extras) await befriend(extra, friends[6]);
  await befriendAll(target, first(7));
  await befriendAll(pendOut, first(7));
  await befriendAll(pendIn, first(7));
  await befriendAll(unconfirmed, first(7));
  setupProblem("unconfirming", await admin.from("profiles").update({ name_confirmed: false }).eq("id", unconfirmed.id));
  setupProblem("Viewer's request", await admin.from("friend_requests").insert({ from_id: viewer.id, to_id: pendOut.id }));
  setupProblem("a request to Viewer", await admin.from("friend_requests").insert({ from_id: pendIn.id, to_id: viewer.id }));
  for (const part of Object.values(parts)) {
    setupProblem("a score part's request", await admin.from("friend_requests").insert({ from_id: part.id, to_id: viewer.id }));
  }
  const { data: groupId, error: groupError } = await viewer.client.rpc("create_group", { p_name: `${TEST_GROUP_PREFIX} ${runId} Suggest` });
  setupProblem("Viewer's group", { error: groupError });
  setupProblem("Mate joining", await admin.from("group_members").insert({ group_id: groupId, user_id: mate.id }));
  const photoPath = `${candB.id}/${randomUUID()}.jpg`;
  setupProblem("B's photo", await admin.from("profiles").update({ avatar_url: photoPath }).eq("id", candB.id));

  // The poster's old picks, long revealed, for others to like and comment on.
  const oldPicks = [];
  {
    const base = Date.parse("2003-01-05T03:00:00Z");
    const rows = [];
    for (let i = 0; i < 25; i += 1) rows.push({ ...testPick(new Date(base + i * 7 * DAY)), user_id: poster.id });
    const { data, error } = await admin.from("picks").insert(rows).select("id");
    setupProblem("the poster's picks", { error });
    oldPicks.push(...data.map((row) => row.id));
  }
  check("A new account's activity score starts at 0", (await scoreOf(idle)) === 0, String(await scoreOf(idle)));

  // The activity, timed from now (just before the refresh runs).
  const picksAt = async (one, offsets) =>
    setupProblem(
      "picks",
      await admin.from("picks").insert(offsets.map((offset) => ({ ...testPick(new Date(serverNow() + offset)), user_id: one.id }))),
    );
  const commentsAt = async (one, offsets) =>
    setupProblem(
      "comments",
      await admin
        .from("comments")
        .insert(offsets.map((offset, i) => ({ pick_id: oldPicks[i % oldPicks.length], user_id: one.id, body: "Suggestion test", created_at: ago(offset) }))),
    );
  const likesAt = async (one, offsets) =>
    setupProblem(
      "likes",
      await admin.from("likes").insert(offsets.map((offset, i) => ({ pick_id: oldPicks[i], user_id: one.id, created_at: ago(offset) }))),
    );
  const plays = async (one, rows) =>
    setupProblem("plays", await admin.from("playback_days").insert(rows.map(([day, count]) => ({ user_id: one.id, day, plays: count }))));
  const visits = async (one, rows) =>
    setupProblem(
      "visits",
      await admin.from("activity_days").insert(rows.map(([day, count, lastSeen]) => ({ user_id: one.id, day, visits: count, last_seen_at: lastSeen }))),
    );
  const recent = (count, step = HOUR) => Array.from({ length: count }, (_, i) => (i + 1) * step);
  const longAgo = () => ago(40 * DAY);

  await picksAt(parts.Picks, [-1, -3, -8, -15, -22, -27].map((days) => days * DAY));
  await picksAt(parts.PickFew, [-2 * DAY, -29 * DAY, -(28 * DAY + HOUR)]);
  await picksAt(parts.Upcoming, [6 * HOUR]);
  await picksAt(parts.JustRevealed, [-MINUTE]);
  await commentsAt(parts.Comments, [DAY, 5 * DAY, 20 * DAY, 29 * DAY]);
  await commentsAt(parts.CommentsMany, recent(10));
  await likesAt(parts.Likes, [...recent(7), 29 * DAY]);
  await likesAt(parts.LikesMany, recent(20));
  await plays(parts.Plays, [[daysAgo(0), 3], [daysAgo(27), 2], [daysAgo(28), 100]]);
  await plays(parts.PlaysMany, [[daysAgo(1), 30]]);
  await visits(parts.Visits, [[daysAgo(1), 3, longAgo()], [daysAgo(27), 4, longAgo()], [daysAgo(28), 50, longAgo()]]);
  await visits(parts.VisitsMany, [[daysAgo(2), 25, longAgo()]]);
  const seen = { Seen23h: 23 * HOUR, Seen25h: 25 * HOUR, Seen71h: 71 * HOUR, Seen73h: 73 * HOUR, Seen6d23h: 7 * DAY - HOUR, Seen7d1h: 7 * DAY + HOUR, Seen27d23h: 28 * DAY - HOUR, Seen28d1h: 28 * DAY + HOUR };
  for (const [label, age] of Object.entries(seen)) await visits(parts[label], [[daysAgo(0), 0, ago(age)]]);
  // Every part at its cap: 100.
  await picksAt(veryActive, [-1, -2, -3, -4].map((days) => days * DAY));
  await commentsAt(veryActive, recent(8));
  await likesAt(veryActive, recent(15));
  await plays(veryActive, [[daysAgo(0), 20]]);
  await visits(veryActive, [[daysAgo(0), 20, ago(HOUR)]]);
  await visits(candB, [[daysAgo(0), 10, ago(HOUR)]]); // 10 + 20
  await likesAt(candC, recent(10)); // 10

  // The score, as the server works it out.
  {
    const error = await runRefresh();
    check("The server can run refresh_activity_scores", !error, error?.message);
  }
  const expected = [
    ["Revealed picks are 5 points each, capped at 20 (six in the last 28 days)", parts.Picks, 20],
    ["A revealed pick is 5 points; picks over 28 days old don't count", parts.PickFew, 5],
    ["A pick for the upcoming reveal doesn't count", parts.Upcoming, 0],
    ["A pick revealed a minute before the refresh counts (reveal_at <= now())", parts.JustRevealed, 5],
    ["Comments written are 2 points each; ones over 28 days old don't count", parts.Comments, 6],
    ["Comments are capped at 15", parts.CommentsMany, 15],
    ["Likes given are 1 point each; ones over 28 days old don't count", parts.Likes, 7],
    ["Likes are capped at 15", parts.LikesMany, 15],
    ["Preview plays are half a point each, over the last 28 Brisbane dates only", parts.Plays, 2.5],
    ["Preview plays are capped at 10", parts.PlaysMany, 10],
    ["Visits are 1 point each, over the last 28 Brisbane dates only", parts.Visits, 7],
    ["Visits are capped at 20", parts.VisitsMany, 20],
    ["Last seen 23 hours before the refresh: 20 points", parts.Seen23h, 20],
    ["Last seen 25 hours before: 15 points", parts.Seen25h, 15],
    ["Last seen 71 hours before: 15 points", parts.Seen71h, 15],
    ["Last seen 73 hours before: 10 points", parts.Seen73h, 10],
    ["Last seen 6 days 23 hours before: 10 points", parts.Seen6d23h, 10],
    ["Last seen 7 days 1 hour before: 5 points", parts.Seen7d1h, 5],
    ["Last seen 27 days 23 hours before: 5 points", parts.Seen27d23h, 5],
    ["Last seen 28 days 1 hour before: 0 points", parts.Seen28d1h, 0],
    ["Every part at its cap adds up to 100", veryActive, 100],
    ["The parts add up (10 visits, and last seen an hour ago: 30)", candB, 30],
    ["Someone with no activity scores 0", idle, 0],
  ];
  const firstScores = new Map();
  for (const [description, one, score] of expected) {
    const actual = await scoreOf(one);
    firstScores.set(one.id, actual);
    check(description, actual === score, `stored ${actual}, expected ${score}`);
  }
  {
    const row = await storedScore(parts.Picks);
    const at = Date.parse(row.activity_score_updated_at ?? "");
    check(
      "The refresh records when it ran (activity_score_updated_at)",
      !row.error && Math.abs(at - serverNow()) < 10 * MINUTE,
      row.error ?? String(row.activity_score_updated_at),
    );
  }

  // Nobody signed in can read or change the score, their own included.
  for (const [who, one] of [["their own", viewer], ["a friend's", f1], ["a group-mate's", mate], ["a stranger's", idle]]) {
    const { error } = await viewer.client.from("profiles").select("activity_score").eq("id", one.id);
    check(`Selecting ${who} activity_score is refused`, refused(error), error?.code ?? "it answered");
  }
  {
    const { error } = await viewer.client.from("profiles").select("activity_score_updated_at").eq("id", viewer.id);
    check("Selecting one's own activity_score_updated_at is refused", refused(error), error?.code ?? "it answered");
    const { data, error: everyError } = await viewer.client.from("profiles").select("*").eq("id", viewer.id);
    check(
      "...and selecting every column doesn't reveal either",
      Boolean(everyError) || (data ?? []).every((row) => !("activity_score" in row) && !("activity_score_updated_at" in row)),
      JSON.stringify(data),
    );
  }
  {
    await viewer.client.from("profiles").update({ activity_score: 99 }).eq("id", viewer.id);
    check("People can't change their own activity_score", (await scoreOf(viewer)) === 0, String(await scoreOf(viewer)));
    await viewer.client.from("profiles").update({ activity_score_updated_at: "2000-01-01T00:00:00Z" }).eq("id", viewer.id);
    const row = await storedScore(viewer);
    check(
      "...or its activity_score_updated_at",
      !row.error && !String(row.activity_score_updated_at ?? "").startsWith("2000-01-01"),
      row.error ?? String(row.activity_score_updated_at),
    );
  }
  {
    const signedIn = await viewer.client.rpc("refresh_activity_scores");
    check("Signed-in people can't run refresh_activity_scores", refused(signedIn.error), signedIn.error?.code ?? "it ran");
    const anon = await loggedOut.rpc("refresh_activity_scores");
    check("Logged-out visitors can't run refresh_activity_scores", refused(anon.error), anon.error?.code ?? "it ran");
  }

  // Dismissing: Target is suggested, until Viewer dismisses them.
  {
    const rows = await suggestionsFor(viewer, { max_count: 10 });
    check("Before being dismissed, a person is suggested (Target, 7 mutual friends)", rowFor(rows, target)?.mutual_count === 7, show(rows));
  }
  {
    const once = await viewer.client.rpc("dismiss_friend_suggestion", { target: target.id });
    const twice = await viewer.client.rpc("dismiss_friend_suggestion", { target: target.id });
    const stored = await storedDismissals({ user_id: viewer.id, dismissed_id: target.id });
    check("People can dismiss a suggestion", !once.error && stored?.length === 1, once.error?.message ?? JSON.stringify(stored));
    check("...and dismissing it again is fine, and stores nothing more", !twice.error && stored?.length === 1, twice.error?.message ?? JSON.stringify(stored));
  }

  // Viewer's suggestions: who's left out, and the order.
  const ten = await suggestionsFor(viewer, { max_count: 10 });
  const tenIds = idsOf(ten);
  const [tieLow, tieHigh] = [tieOne, tieTwo].sort((one, other) => (one.id < other.id ? -1 : 1));
  check("friend_suggestions answers Viewer with a list", Array.isArray(ten) && ten.length > 0, JSON.stringify(ten?.error ?? ten));
  check("It never suggests the caller", Array.isArray(ten) && !tenIds.includes(viewer.id), show(ten));
  check("...or one of their friends (F1, who shares six of their friends)", Array.isArray(ten) && !tenIds.includes(f1.id), show(ten));
  check("...or someone whose name isn't confirmed", Array.isArray(ten) && !tenIds.includes(unconfirmed.id), show(ten));
  check("...or someone the caller has sent a friend request", Array.isArray(ten) && !tenIds.includes(pendOut.id), show(ten));
  check("...or someone who has sent the caller a friend request", Array.isArray(ten) && !tenIds.includes(pendIn.id), show(ten));
  check("...or someone the caller has dismissed", Array.isArray(ten) && !tenIds.includes(target.id), show(ten));
  check(
    "Ordered by 20 × mutual friends + activity score: B (6, 30), A (7, 0), C (6, 10), then the two 5-mutual people",
    isDeepStrictEqual(tenIds.slice(0, 5), [candB.id, candA.id, candC.id, tieLow.id, tieHigh.id]),
    show(ten),
  );
  check(
    "Ties are broken by user id, after more mutual friends",
    tenIds.indexOf(tieLow.id) !== -1 && tenIds.indexOf(tieLow.id) < tenIds.indexOf(tieHigh.id),
    show(ten),
  );
  check(
    "Each suggestion gives the number of mutual friends",
    Array.isArray(ten) && isDeepStrictEqual(ten.slice(0, 5).map((row) => row.mutual_count), [6, 7, 6, 5, 5]),
    show(ten),
  );
  check("A group-mate who isn't a friend yet is suggested like anyone else", rowFor(ten, mate)?.mutual_count === 4, show(ten));
  {
    const active = tenIds.indexOf(veryActive.id);
    check(
      "A very active stranger (no mutual friends, score 100) is suggested, after a tie on ranking with more mutual friends",
      active !== -1 && active > tenIds.indexOf(tieHigh.id) && rowFor(ten, veryActive)?.mutual_count === 0,
      show(ten),
    );
    const extraPlaces = extras.map((extra) => tenIds.indexOf(extra.id)).filter((place) => place !== -1);
    check(
      "...and comes before people with one mutual friend and no activity (100 against 20)",
      active !== -1 && extraPlaces.every((place) => place > active),
      show(ten),
    );
  }
  check("A stranger with no mutual friends and no activity isn't suggested", Array.isArray(ten) && !tenIds.includes(idle.id), show(ten));
  {
    const rows = Array.isArray(ten) ? ten : [];
    check(
      "Each suggestion holds only user_id, display_name, avatar_url and mutual_count (no score, ranking or last seen)",
      rows.length > 0 && rows.every((row) => isDeepStrictEqual(Object.keys(row).sort(), ["avatar_url", "display_name", "mutual_count", "user_id"])),
      JSON.stringify(rows[0]),
    );
    const b = rowFor(ten, candB);
    const { data: found } = await viewer.client.rpc("search_people", { p_query: `Test SugB ${runId}` });
    const searched = (found ?? []).find((row) => row.person_id === candB.id);
    check(
      "...with the person's name, and the same photo name search shows",
      b?.display_name === `Test SugB ${runId}` && b?.avatar_url === photoPath && searched?.person_photo === photoPath,
      JSON.stringify({ b, searched }),
    );
  }

  // How many come back.
  {
    const byDefault = await suggestionsFor(viewer);
    check(
      "Five suggestions by default",
      isDeepStrictEqual(idsOf(byDefault), [candB.id, candA.id, candC.id, tieLow.id, tieHigh.id]),
      show(byDefault),
    );
    const three = await suggestionsFor(viewer, { max_count: 3 });
    check("max_count 3 gives the top three", isDeepStrictEqual(idsOf(three), [candB.id, candA.id, candC.id]), show(three));
    const zero = await suggestionsFor(viewer, { max_count: 0 });
    check("max_count 0 is raised to 1", isDeepStrictEqual(idsOf(zero), [candB.id]), show(zero));
    const negative = await suggestionsFor(viewer, { max_count: -4 });
    check("...as is a negative max_count", isDeepStrictEqual(idsOf(negative), [candB.id]), show(negative));
    const fifty = await suggestionsFor(viewer, { max_count: 50 });
    check("max_count 50 is lowered to 10", Array.isArray(fifty) && fifty.length === 10, show(fifty));
  }

  // The owner account counts as a mutual friend like anyone else (borrowing
  // the owner setting for a moment, with its switch off).
  if (IS_LIVE) {
    console.log("  (The owner check is skipped on the live database: it's Lewis's real setting.)");
  } else {
    const { data: settings, error } = await admin.from("app_settings").select("owner_id, auto_friend_owner").single();
    if (error) throw new Error(`Couldn't read app_settings: ${error.message}`);
    settingsToRestore = { owner_id: settings.owner_id, auto_friend_owner: settings.auto_friend_owner };
    try {
      await admin.from("app_settings").update({ owner_id: f1.id, auto_friend_owner: false }).eq("id", true);
      const rows = await suggestionsFor(viewer, { max_count: 10 });
      check("The owner account counts as a mutual friend like anyone else", rowFor(rows, candA)?.mutual_count === 7, show(rows));
    } finally {
      await restoreSettings();
    }
  }

  // Dismissals are private to the person who made them.
  {
    const { data, error } = await viewer.client.from(DISMISSALS).select("user_id, dismissed_id");
    check(
      "People can read their own dismissals",
      !error && (data ?? []).some((row) => row.user_id === viewer.id && row.dismissed_id === target.id),
      error?.message ?? JSON.stringify(data),
    );
  }
  {
    const rows = await suggestionsFor(target, { max_count: 10 });
    check("Dismissing affects only the caller's suggestions: Viewer is still suggested to Target", rowFor(rows, viewer)?.mutual_count === 7, show(rows));
  }
  const othersSee = async () => {
    const { data, error } = await target.client.from(DISMISSALS).select("user_id, dismissed_id");
    return { error, rows: data ?? [] };
  };
  {
    const { error, rows } = await othersSee();
    check(
      "The dismissed person (a stranger) can't read the dismissal",
      !rows.some((row) => row.user_id === viewer.id || row.dismissed_id === target.id),
      error?.message ?? JSON.stringify(rows),
    );
  }
  await befriend(viewer, target);
  {
    const { error, rows } = await othersSee();
    check("...nor once they're friends", !rows.some((row) => row.user_id === viewer.id), error?.message ?? JSON.stringify(rows));
  }
  setupProblem("unfriending Target", await unfriend(viewer, target));
  setupProblem("Target joining", await admin.from("group_members").insert({ group_id: groupId, user_id: target.id }));
  {
    const { error, rows } = await othersSee();
    check("...nor as a group-mate", !rows.some((row) => row.user_id === viewer.id), error?.message ?? JSON.stringify(rows));
  }
  {
    await target.client.from(DISMISSALS).insert({ user_id: viewer.id, dismissed_id: mate.id });
    const forged = await storedDismissals({ user_id: viewer.id, dismissed_id: mate.id });
    check("Nobody can add a dismissal for someone else", Array.isArray(forged) && forged.length === 0, JSON.stringify(forged));
    await target.client.from(DISMISSALS).delete().eq("user_id", viewer.id);
    const kept = await storedDismissals({ user_id: viewer.id, dismissed_id: target.id });
    check("...or remove someone else's", kept?.length === 1, JSON.stringify(kept));
  }
  {
    const unknown = randomUUID();
    const { error } = await viewer.client.rpc("dismiss_friend_suggestion", { target: unknown });
    const stored = await storedDismissals({ user_id: viewer.id, dismissed_id: unknown });
    check("Dismissing an unknown person does nothing, without an error", !error && Array.isArray(stored) && stored.length === 0, error?.message ?? JSON.stringify(stored));
    const self = await viewer.client.rpc("dismiss_friend_suggestion", { target: viewer.id });
    const selfStored = await storedDismissals({ user_id: viewer.id, dismissed_id: viewer.id });
    check("...as does dismissing oneself", !self.error && Array.isArray(selfStored) && selfStored.length === 0, self.error?.message ?? JSON.stringify(selfStored));
  }
  {
    const list = await loggedOut.rpc("friend_suggestions");
    check("Logged-out visitors can't call friend_suggestions", refused(list.error), list.error?.code ?? "it answered");
    const dismiss = await loggedOut.rpc("dismiss_friend_suggestion", { target: target.id });
    check("Logged-out visitors can't call dismiss_friend_suggestion", refused(dismiss.error), dismiss.error?.code ?? "it answered");
    const { data, error } = await loggedOut.from(DISMISSALS).select("user_id");
    check("...or read any dismissals", Boolean(error) || (data ?? []).length === 0, JSON.stringify(data));
  }

  // The score is read as stored: new activity counts from the next refresh.
  const newcomer = await silent("SugNewcomer"); // 4 mutual: 80 now, 130 after the refresh
  await leaveOwner([newcomer]);
  await befriendAll(newcomer, first(4));
  await visits(newcomer, [[daysAgo(0), 25, ago(MINUTE)]]);
  await plays(newcomer, [[daysAgo(0), 30]]);
  check("A new account stays at 0 until the next refresh, whatever it does", (await scoreOf(newcomer)) === 0, String(await scoreOf(newcomer)));
  {
    const rows = await suggestionsFor(viewer, { max_count: 10 });
    const ids = idsOf(rows);
    check(
      "Suggestions use the stored score, not today's activity (the newcomer ranks on 4 mutual friends alone, after the very active stranger)",
      ids.includes(newcomer.id) && ids.indexOf(newcomer.id) > ids.indexOf(veryActive.id) && ids.indexOf(veryActive.id) !== -1,
      show(rows),
    );
  }
  {
    const error = await runRefresh();
    const changed = [];
    for (const [, one] of expected) {
      const again = await scoreOf(one);
      if (again !== firstScores.get(one.id) || typeof again !== "number") changed.push(`${one.label}: ${firstScores.get(one.id)} → ${again}`);
    }
    check("Running the refresh again gives the same scores", !error && changed.length === 0, error?.message ?? changed.join(", "));
    check("...and the next refresh scores the newcomer (25 visits, 30 plays, seen a minute ago: 50)", (await scoreOf(newcomer)) === 50, String(await scoreOf(newcomer)));
    const rows = await suggestionsFor(viewer, { max_count: 10 });
    const ids = idsOf(rows);
    check(
      "...after which the newcomer ranks above the 5-mutual people (130 against 100)",
      ids.includes(newcomer.id) && ids.indexOf(newcomer.id) < ids.indexOf(tieLow.id),
      show(rows),
    );
  }

  // Mutual friends and requests are always current.
  {
    const cancelled = await viewer.client.rpc("cancel_friend_request", { p_person_id: pendOut.id });
    const declined = await viewer.client.rpc("decline_friend_request", { p_person_id: pendIn.id });
    if (cancelled.error || declined.error) throw new Error(`Couldn't answer the requests: ${(cancelled.error ?? declined.error).message}`);
    const rows = await suggestionsFor(viewer, { max_count: 10 });
    check("A cancelled friend request no longer keeps someone out", rowFor(rows, pendOut)?.mutual_count === 7, show(rows));
    check("...nor does a declined one", rowFor(rows, pendIn)?.mutual_count === 7, show(rows));
  }
  {
    await befriend(viewer, candA);
    const asked = await viewer.client.rpc("send_friend_request", { p_person_id: candC.id });
    if (asked.error) throw new Error(`Couldn't ask C: ${asked.error.message}`);
    await befriend(candB, friends[6]); // B now shares all seven
    const rows = await suggestionsFor(viewer, { max_count: 10 });
    const ids = idsOf(rows);
    check("Someone who has just become a friend drops out", Array.isArray(rows) && !ids.includes(candA.id), show(rows));
    check("...as does someone just sent a friend request (Add friend)", Array.isArray(rows) && !ids.includes(candC.id), show(rows));
    check("A new mutual friend counts at once", rowFor(rows, candB)?.mutual_count === 7, show(rows));
  }

  // A new Google account: nothing until it confirms its name, then only
  // active strangers, as it has no friends.
  const google = await createGooglePerson("SugGoogle", `Test SugGoogle ${runId}`);
  {
    const { data, error } = await google.client.rpc("friend_suggestions", { max_count: 10 });
    check("Someone whose name isn't confirmed gets no suggestions", !error && Array.isArray(data) && data.length === 0, error?.message ?? show(data));
    await google.client.rpc("dismiss_friend_suggestion", { target: veryActive.id });
    const stored = await storedDismissals({ user_id: google.id });
    check("...and can't dismiss anyone", Array.isArray(stored) && stored.length === 0, JSON.stringify(stored));
  }
  {
    const { error } = await google.client.rpc("confirm_my_name", { p_name: `Test SugGoogle ${runId}` });
    if (error) throw new Error(`Couldn't confirm the Google account's name: ${error.message}`);
    await leaveOwner([google]);
    const rows = await suggestionsFor(google, { max_count: 10 });
    const list = Array.isArray(rows) ? rows : [];
    check(
      "Someone new with no friends gets only active strangers (no mutual friends, the very active one included)",
      list.length > 0 && list.every((row) => row.mutual_count === 0) && idsOf(list).includes(veryActive.id) && !idsOf(list).includes(idle.id),
      show(rows),
    );
  }
}

// Who the pick reminders name (reminder_friends): for each person asked
// about, how many of their friends have picked for an upcoming reveal, and up
// to three of those friends' names, closest first. The server's secret key
// only. The spec is the /feature run "social-reminders".
async function reminderFriends(seeing) {
  console.log("\nFriends named in the pick reminders");
  try {
    await reminderFriendsChecks(seeing);
  } catch (error) {
    check("The pick reminder checks ran to the end", false, error.message);
  }
}

async function reminderFriendsChecks({ sam, friend, groupMate: mate, stranger }) {
  const HOUR = 60 * 60 * 1000;
  const { previous: latest, next } = weeklyTimesAround(serverNow(), REVEAL_SCHEDULE);
  const upcoming = new Date(next);
  const daysAgo = (days) => new Date(serverNow() - days * DAY).toISOString();
  const setUp = (what, { data, error }) => {
    if (error) throw new Error(`Couldn't set up the pick reminders (${what}): ${error.message}`);
    return data;
  };
  const ask = async (client, people, reveal = upcoming) => {
    const { data, error } = await client.rpc("reminder_friends", { p_reveal_at: reveal.toISOString(), p_people: people });
    return { rows: data ?? [], error };
  };
  const why = ({ rows, error }) => (error ? `${error.code} ${error.message}` : JSON.stringify(rows));

  // --- Who may ask -----------------------------------------------------------------------------
  for (const [who, client] of [
    ["Logged-out visitors", loggedOut],
    ["Signed-in people, even about themselves,", sam.client],
    ["Someone's friends", friend.client],
    ["Someone's group-mates", mate.client],
    ["Strangers", stranger.client],
  ]) {
    const answer = await ask(client, [sam.id]);
    check(`${who} can't ask which friends a reminder would name`, answer.error?.code === "42501", why(answer));
  }

  // --- The people ------------------------------------------------------------------------------
  // None of them logs in (Supabase limits logins). `viewers` are the people
  // being reminded, and Ada, Bea and Cal are friends of them all.
  const people = [];
  const person = async (label) => {
    const made = await createTestPerson(`Rem${label}`, { logIn: false });
    made.name = `Test Rem${label} ${runId}`;
    people.push(made);
    return made;
  };
  const pool = [await person("Ada"), await person("Bea"), await person("Cal")];
  const outsider = await person("Outsider"); // nobody's friend, whose post others talk about

  // Posts, all revealed long ago: what counts is when something was done.
  const addPosts = async (owners, count) => {
    const first = Date.parse("2004-01-04T03:00:00Z");
    const rows = owners.flatMap((owner) =>
      Array.from({ length: count }, (_, week) => ({ ...testPick(new Date(first + week * 7 * DAY)), user_id: owner.id })),
    );
    const added = setUp("posts", await admin.from("picks").insert(rows).select("id, user_id"));
    for (const owner of owners) owner.posts = added.filter((row) => row.user_id === owner.id).map((row) => row.id);
  };

  // What people did, saved all at once by saveActivity().
  const activity = { comments: [], likes: [], post_listens: [], mix_comments: [], mix_likes: [], mix_listens: [] };
  const saveActivity = async () => {
    for (const [table, rows] of Object.entries(activity)) {
      if (rows.length) setUp(table, await admin.from(table).insert(rows));
      activity[table] = [];
    }
  };
  // The next of `owner`'s posts that `one` and `other` haven't used yet.
  const used = new Map();
  const freshPost = (owner, one, other) => {
    const key = `${owner.id} ${one.id} ${other.id}`;
    const index = used.get(key) ?? 0;
    used.set(key, index + 1);
    if (!owner.posts[index]) throw new Error(`${owner.label} needs more posts`);
    return owner.posts[index];
  };
  const addComments = (table, column, post, by, ages, parent = null) => {
    for (const days of ages) {
      activity[table].push({ id: randomUUID(), [column]: post, user_id: by.id, body: "Reminder test", created_at: daysAgo(days), parent_id: parent });
    }
  };
  // An original comment by the post's own owner, for replies to answer.
  const ownComment = (table, column, post, owner) => {
    addComments(table, column, post, owner, [1]);
    return activity[table].at(-1).id;
  };

  // Each of these is one thing done between a viewer and a friend, each on a
  // post of its own. Ages are in days, and comments take one age per comment
  // (all on one post).
  const comment = (...ages) => (viewer, pal) => addComments("comments", "pick_id", freshPost(pal, viewer, pal), viewer, ages);
  const theirComment = (...ages) => (viewer, pal) => addComments("comments", "pick_id", freshPost(viewer, viewer, pal), pal, ages);
  const like = (days = 1) => (viewer, pal) =>
    activity.likes.push({ pick_id: freshPost(pal, viewer, pal), user_id: viewer.id, created_at: daysAgo(days) });
  const theirLike = (days = 1) => (viewer, pal) =>
    activity.likes.push({ pick_id: freshPost(viewer, viewer, pal), user_id: pal.id, created_at: daysAgo(days) });
  const listen = (days = 1) => (viewer, pal) =>
    activity.post_listens.push({ pick_id: freshPost(pal, viewer, pal), user_id: viewer.id, first_listened_at: daysAgo(days) });
  const theirListen = (days = 1) => (viewer, pal) =>
    activity.post_listens.push({ pick_id: freshPost(viewer, viewer, pal), user_id: pal.id, first_listened_at: daysAgo(days) });
  // Replies to the post owner's own comment (which counts for nothing).
  const reply = (...ages) => (viewer, pal) => {
    const post = freshPost(pal, viewer, pal);
    addComments("comments", "pick_id", post, viewer, ages, ownComment("comments", "pick_id", post, pal));
  };
  const theirReply = (...ages) => (viewer, pal) => {
    const post = freshPost(viewer, viewer, pal);
    addComments("comments", "pick_id", post, pal, ages, ownComment("comments", "pick_id", post, viewer));
  };
  // Two comments and three replies by the viewer, on one post of the friend's.
  const fiveOnOnePost = (viewer, pal) => {
    const post = freshPost(pal, viewer, pal);
    addComments("comments", "pick_id", post, viewer, [1, 2]);
    addComments("comments", "pick_id", post, viewer, [3, 4, 5], ownComment("comments", "pick_id", post, pal));
  };
  // The same on Midweek Mix answers (each person has one).
  const mixComment = (...ages) => (viewer, pal) => addComments("mix_comments", "answer_id", pal.answer, viewer, ages);
  const theirMixComment = (...ages) => (viewer, pal) => addComments("mix_comments", "answer_id", viewer.answer, pal, ages);
  const mixLike = (days = 1) => (viewer, pal) =>
    activity.mix_likes.push({ answer_id: pal.answer, user_id: viewer.id, created_at: daysAgo(days) });
  const theirMixLike = (days = 1) => (viewer, pal) =>
    activity.mix_likes.push({ answer_id: viewer.answer, user_id: pal.id, created_at: daysAgo(days) });
  const mixListen = (days = 1) => (viewer, pal) =>
    activity.mix_listens.push({ answer_id: pal.answer, user_id: viewer.id, listened_at: daysAgo(days) });
  const theirMixListen = (days = 1) => (viewer, pal) =>
    activity.mix_listens.push({ answer_id: viewer.answer, user_id: pal.id, listened_at: daysAgo(days) });
  const mixReply = (...ages) => (viewer, pal) =>
    addComments("mix_comments", "answer_id", pal.answer, viewer, ages, ownComment("mix_comments", "answer_id", pal.answer, pal));
  const theirMixReply = (...ages) => (viewer, pal) =>
    addComments("mix_comments", "answer_id", viewer.answer, pal, ages, ownComment("mix_comments", "answer_id", viewer.answer, viewer));
  // Everything both of them can do on somebody else's post, replies to each other included.
  const allOnTheOutsidersPost = (viewer, pal) => {
    const [post] = outsider.posts;
    const original = ownComment("comments", "pick_id", post, viewer);
    addComments("comments", "pick_id", post, pal, [1, 2], original);
    addComments("comments", "pick_id", post, viewer, [1, 2], ownComment("comments", "pick_id", post, pal));
    for (const one of [viewer, pal]) {
      activity.likes.push({ pick_id: post, user_id: one.id, created_at: daysAgo(1) });
      activity.post_listens.push({ pick_id: post, user_id: one.id, first_listened_at: daysAgo(1) });
    }
  };

  // Points to measure against: listens at 1 each, and one from 40 days ago
  // for a half. points() also uses comments, at 3 each, for bigger totals.
  const listens = (total) => [...Array.from({ length: Math.floor(total) }, () => listen()), ...(total % 1 ? [listen(40)] : [])];
  const points = (total) => {
    const comments = Math.min(3, Math.floor(total / 3));
    return [...Array.from({ length: comments }, () => comment(1)), ...listens(total - comments * 3)];
  };

  // --- The order, one viewer per case ------------------------------------------------------------
  // `friends` is what was done with each friend, in the order they should be
  // named. Their friendships are dated so that a tie would give the opposite
  // order: `since` is how many days ago each became a friend.
  const between = (above, item, below) => ({ friends: [above, item, below] });
  // Worth nothing: below half a point, and below a newer friend with no
  // activity at all (any points would put it above that friend).
  const nothing = (item) => ({ friends: [listens(0.5), [], item], since: [30, 10, 20] });
  const cases = [
    { says: "Your comment on a friend's post is 3 points", ...between(listens(3.5), [comment(1)], listens(2.5)) },
    { says: "Your like on a friend's post is 2 points", ...between(listens(4.5), [like(), like()], listens(3.5)) },
    { says: "Your listen to a friend's post is 1 point", ...between([theirComment(1)], [listen()], [theirComment(40)]) },
    { says: "A friend's comment on your post is 1.5 points", ...between(listens(3.5), [theirComment(1), theirComment(1)], listens(2.5)) },
    { says: "A friend's like on your post is 1 point", ...between(listens(3.5), [theirLike(), theirLike(), theirLike()], listens(2.5)) },
    { says: "Your reply on a friend's post counts as a comment (and their comments on their own post don't)", ...between(listens(3.5), [reply(1)], listens(2.5)) },
    { says: "A friend's reply on your post counts as their comment", ...between(listens(2), [theirReply(1)], listens(1)) },
    { says: "At most 3 of your comments count on one post, replies included", ...between(points(9.5), [fiveOnOnePost], points(8.5)) },
    { says: "...but that's per post: 2 comments on each of two posts all count", ...between(points(12.5), [comment(1, 2), comment(1, 2)], points(11.5)) },
    { says: "At most 3 of a friend's comments count on one of your posts", ...between(listens(5), [theirComment(1, 2, 3, 4, 5)], listens(4)) },
    { says: "With more than 3 comments on one post, the newest 3 count", ...between(points(8), [comment(40, 41, 42, 1, 2)], points(7)) },
    { says: "Something from just under 28 days ago counts in full", ...between(listens(3.5), [comment(28 - 1 / 24)], listens(2.5)) },
    { says: "Something from just over 28 days ago counts half", ...between(listens(2), [comment(28 + 1 / 24)], listens(1)) },
    { says: "Something from just under 56 days ago still counts half", ...between(listens(2), [comment(56 - 1 / 24)], listens(1)) },
    { says: "Something from just over 56 days ago counts for nothing", ...nothing([comment(56 + 1 / 24)]) },
    {
      says: "From 28 to 56 days ago, every kind of activity on posts counts half (4.25 points, not 8.5)",
      ...between([like(), theirComment(1), theirLike()], [comment(40), like(40), listen(40), theirComment(40), theirLike(40)], [like(), like()]),
    },
    {
      says: "Every kind of activity on posts counts for nothing after 56 days",
      ...nothing([comment(57), like(57), listen(57), theirComment(57), theirLike(57)]),
    },
    { says: "A friend listening to your posts counts for nothing", ...nothing([theirListen(), theirListen(), theirListen()]) },
    { says: "What two friends do on somebody else's post counts for nothing", ...nothing([allOnTheOutsidersPost]) },
    {
      says: "Ties go to the friend who shares more groups with the person (not who's in more groups)",
      friends: [[], [], []],
      groups: [["viewer", 0, 1], ["viewer", 0], [2, "outsider"], [2, "outsider"], [2, "outsider"]],
    },
    { says: "...then to the more recent friendship", friends: [[], [], []], since: [10, 20, 30] },
    { says: "...then to the lower user ID", friends: [[], [], []], since: [20, 20, 20], byId: true },
    {
      says: "Friends with the same points are tied too, however they got them",
      friends: [listens(2), [like()], listens(1)],
      groups: [["viewer", 0]],
    },
    {
      says: "Points come before shared groups",
      friends: [listens(0.5), [], []],
      groups: [["viewer", 1, 2], ["viewer", 1]],
    },
  ];
  // The live database gets no test prompts (everyone signed in could read them).
  const mixCases = [
    { says: "Your comment on a friend's Midweek Mix answer is 3 points", ...between(listens(3.5), [mixComment(1)], listens(2.5)) },
    { says: "Your like on a friend's answer is 2 points", ...between(listens(2.5), [mixLike()], listens(1.5)) },
    { says: "Your listen to a friend's answer is 1 point", ...between(listens(1.5), [mixListen()], listens(0.5)) },
    { says: "A friend's comment on your answer is 1.5 points", ...between(listens(2), [theirMixComment(1)], listens(1)) },
    { says: "A friend's like on your answer is 1 point", ...between(listens(1.5), [theirMixLike()], listens(0.5)) },
    { says: "Replies on answers count as comments, both ways", ...between(listens(5), [mixReply(1), theirMixReply(1)], listens(4)) },
    {
      says: "At most 3 comments count on one answer, both ways",
      ...between(points(14), [mixComment(1, 2, 3, 4, 5), theirMixComment(1, 2, 3, 4, 5)], points(13)),
    },
    {
      says: "From 28 to 56 days ago, every kind of activity on answers counts half (4.25 points, not 8.5)",
      ...between([like(), theirComment(1), theirLike()], [mixComment(40), mixLike(40), mixListen(40), theirMixComment(40), theirMixLike(40)], [like(), like()]),
    },
    {
      says: "Every kind of activity on answers counts for nothing after 56 days",
      ...nothing([mixComment(57), mixLike(57), mixListen(57), theirMixComment(57), theirMixLike(57)]),
    },
    { says: "A friend listening to your answer counts for nothing", ...nothing([theirMixListen()]) },
  ];
  for (const one of cases) one.viewer = await person(`V${people.length}`);
  if (IS_LIVE) {
    console.log("  (Midweek Mix activity is skipped on the live database: everyone signed in could read its test prompt.)");
  } else {
    const { answer } = await gifTestPrompt("Reminders", 2014);
    for (const pal of pool) pal.answer = await answer(pal, { asServer: true });
    for (const one of mixCases) {
      one.viewer = await person(`V${people.length}`);
      one.viewer.answer = await answer(one.viewer, { asServer: true });
    }
    cases.push(...mixCases);
  }

  // The people for who is counted, and who isn't. Everyone but Dot has done
  // more with Wren than Ada, Bea and Cal have.
  const wren = await person("Wren"); // the person reminded
  const dot = await person("Dot"); // a friend with no activity, has picked
  const notPicked = await person("NotPicked"); // a friend who hasn't picked
  const removed = await person("Removed"); // a friend who picked, then removed it
  const pastOnly = await person("PastOnly"); // a friend who only picked for the last reveal
  const another = await person("Another"); // a friend who picked for the reveal after this one
  const wrensMate = await person("Mate"); // a group-mate, not a friend, has picked
  const ex = await person("Ex"); // a friend until they were unfriended, has picked
  const unknown = await person("Unknown"); // a stranger to Wren, has picked

  // While the owner switch is on, every account is also the owner's friend.
  // These people aren't, so only the friends made here count.
  if (ownerId) {
    const ids = people.map((one) => one.id);
    setUp("leaving the owner", await admin.from("friendships").delete().eq("user_id", ownerId).in("friend_id", ids));
    setUp("leaving the owner", await admin.from("friendships").delete().eq("friend_id", ownerId).in("user_id", ids));
  }
  await addPosts(pool, 8);
  await addPosts([outsider, wren, ...cases.map((one) => one.viewer)], 4);

  const friendships = [];
  const befriend = (one, other, since) =>
    friendships.push({ user_id: one.id, friend_id: other.id, created_at: since }, { user_id: other.id, friend_id: one.id, created_at: since });
  const addGroup = async (members) => {
    const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    const group = setUp(
      "a group",
      await admin
        .from("groups")
        .insert({
          name: `${TEST_GROUP_PREFIX} ${runId} Reminders`,
          colour: COLOURS[0],
          invite_code: Array.from(randomBytes(8), (byte) => alphabet[byte % alphabet.length]).join(""),
          created_by: members[0].id,
        })
        .select("id")
        .single(),
    );
    setUp("group members", await admin.from("group_members").insert(members.map((one) => ({ group_id: group.id, user_id: one.id }))));
  };

  for (const [index, one] of cases.entries()) {
    // Ada, Bea and Cal take turns at each place.
    one.expected = one.byId
      ? [...pool].sort((x, y) => (x.id < y.id ? -1 : 1))
      : pool.map((_, place) => pool[(index + place) % pool.length]);
    const since = (one.since ?? [30, 20, 10]).map(daysAgo);
    if (one.byId) since.fill(since[0]);
    one.expected.forEach((pal, place) => {
      befriend(one.viewer, pal, since[place]);
      for (const act of one.friends[place]) act(one.viewer, pal);
    });
    for (const members of one.groups ?? []) {
      await addGroup(members.map((who) => (who === "viewer" ? one.viewer : who === "outsider" ? outsider : one.expected[who])));
    }
  }

  const [ada, bea, cal] = pool;
  const closeToWren = [notPicked, removed, pastOnly, another, wrensMate, ex, unknown];
  for (const one of closeToWren) for (let i = 0; i < 4; i += 1) theirComment(1, 2, 3)(wren, one);
  for (const [pal, total] of [[cal, 3], [ada, 2], [bea, 1]]) for (const act of listens(total)) act(wren, pal);
  for (const pal of [ada, bea, cal, dot, notPicked, removed, pastOnly, another, ex]) befriend(wren, pal, daysAgo(20));
  befriend(another, ada, daysAgo(20));
  setUp("friendships", await admin.from("friendships").insert(friendships));
  setUp("unfriending", await admin.from("friendships").delete().eq("user_id", wren.id).eq("friend_id", ex.id));
  setUp("unfriending", await admin.from("friendships").delete().eq("user_id", ex.id).eq("friend_id", wren.id));
  await addGroup([wren, wrensMate]);
  await saveActivity();

  const pickFor = async (who, reveal) =>
    setUp(
      "picks",
      await admin.from("picks").insert(who.map((one) => ({ ...testPick(reveal, { track_name: "Secret song" }), user_id: one.id }))),
    );
  await pickFor([ada, bea, cal, dot, removed, wrensMate, ex, unknown], upcoming);
  await pickFor([pastOnly], new Date(latest));
  await pickFor([another], new Date(next + 7 * DAY));
  setUp("removing a pick", await admin.from("picks").delete().eq("user_id", removed.id).eq("reveal_at", upcoming.toISOString()));
  setUp(
    "changing a song",
    await admin.from("picks").update({ track_name: "Another secret song" }).eq("user_id", cal.id).eq("reveal_at", upcoming.toISOString()),
  );

  // --- Who is counted and named ------------------------------------------------------------------
  const nobody = randomUUID(); // no such account
  const asked = [wren, notPicked, another, ada, wrensMate, ex, unknown].map((one) => one.id);
  const answer = await ask(admin, [...asked, nobody]);
  const rowFor = (one, { rows } = answer) => rows.find((row) => row.user_id === one.id);
  const is = (row, count, named) =>
    row?.friends_picked === count && isDeepStrictEqual(row?.names, named.map((one) => one.name));
  check("The server's secret key gets an answer", !answer.error && answer.rows.length > 0, why(answer));
  check(
    "It counts the friends who've picked (a changed song still counts) and names the closest three of them, closest first",
    is(rowFor(wren), 4, [cal, ada, bea]),
    why(answer),
  );
  for (const [who, one] of [
    ["A closer friend who hasn't picked", notPicked],
    ["A friend who removed their pick", removed],
    ["A friend who only picked for the last reveal", pastOnly],
    ["A friend who picked for a different upcoming reveal", another],
    ["A group-mate who isn't a friend, however active,", wrensMate],
    ["Someone since unfriended, however active before,", ex],
    ["A stranger, however active,", unknown],
  ]) {
    const row = rowFor(wren);
    check(`${who} is never counted or named`, row?.friends_picked === 4 && !row.names?.includes(one.name), why(answer));
  }
  check("Someone whose only friend hasn't picked gets a count of 0 and an empty list, not null", is(rowFor(notPicked), 0, []), why(answer));
  check("Each person's answer is about their own friends (one of two has picked)", is(rowFor(another), 1, [ada]), why(answer));
  check("Someone who has picked themselves still gets a row", is(rowFor(ada), 0, []), why(answer));
  check(
    "There's one row for each person with a friend, and none for a group-mate or stranger without friends, or an unknown ID",
    !answer.error && isDeepStrictEqual(answer.rows.map((row) => row.user_id).sort(), [wren, notPicked, another, ada].map((one) => one.id).sort()),
    why(answer),
  );
  check(
    "It gives only the person, the count and the names: no scores, songs or who did what",
    answer.rows.length > 0 &&
      answer.rows.every((row) => isDeepStrictEqual(Object.keys(row).sort(), ["friends_picked", "names", "user_id"])) &&
      !/secret song/i.test(JSON.stringify(answer.rows)),
    why(answer),
  );
  {
    const past = await ask(admin, [wren.id], new Date(latest));
    check("A reveal that has already happened gives no rows (a friend picked for it)", !past.error && past.rows.length === 0, why(past));
    const justGone = await ask(admin, [wren.id], new Date(serverNow() - HOUR));
    check("...and neither does any other time in the past", !justGone.error && justGone.rows.length === 0, why(justGone));
    const none = await ask(admin, []);
    check("Asking about nobody gives no rows, and no error", !none.error && none.rows.length === 0, why(none));
  }

  // --- Who is closest ----------------------------------------------------------------------------
  const order = await ask(admin, cases.map((one) => one.viewer.id));
  for (const one of cases) {
    const row = rowFor(one.viewer, order);
    check(
      one.says,
      is(row, 3, one.expected),
      order.error ? why(order) : `named ${row?.names?.join(", ")}; expected ${one.expected.map((pal) => pal.name).join(", ")}`,
    );
  }
}

// The owner switch, on the test database only. The real setting is put back
// afterwards (and again at the very end, if a check stops the run early).
async function ownerSwitch(settings) {
  console.log("\nThe owner switch");
  settingsToRestore = { owner_id: settings.owner_id, auto_friend_owner: settings.auto_friend_owner };
  try {
    const owner = await createTestPerson("Owner");
    const someone = await createTestPerson("Someone");
    await admin.from("app_settings").update({ owner_id: owner.id, auto_friend_owner: true }).eq("id", true);
    ownerId = null; // count the owner's friendships in this section

    const newcomer = await createTestPerson("Newcomer");
    check(
      "With the switch on, a new account becomes the owner's friend",
      await areFriends(newcomer.id, owner.id),
    );
    check("...and nobody else's", (await friendsOf(newcomer.id)).length === 1 && !(await areFriends(newcomer.id, someone.id)));
    check("...so they can see each other", await canSeeProfile(newcomer.client, owner.id));

    // Unique display names: a new Google account isn't anyone's friend until
    // it confirms its name.
    const googleNewcomer = await createGooglePerson("OwnerGoogle", `Owner Google ${runId}`);
    check(
      "With the switch on, a new Google account isn't made the owner's friend before it confirms its name",
      (await friendsOf(googleNewcomer.id)).length === 0,
    );
    {
      const { error } = await googleNewcomer.client.rpc("confirm_my_name", { p_name: `Owner Google ${runId}` });
      check(
        "...but becomes the owner's friend when it confirms (confirm_my_name)",
        !error && (await areFriends(googleNewcomer.id, owner.id)),
        error?.message,
      );
      check("...and nobody else's", (await friendsOf(googleNewcomer.id)).length === 1);
    }

    await admin.from("app_settings").update({ auto_friend_owner: false }).eq("id", true);
    const later = await createTestPerson("Later");
    check("With the switch off, a new account isn't made anyone's friend", (await friendsOf(later.id)).length === 0);
    {
      const googleLater = await createGooglePerson("OwnerGoogleLater", `Owner Google Later ${runId}`);
      const { error } = await googleLater.client.rpc("confirm_my_name", { p_name: `Owner Google Later ${runId}` });
      check(
        "With the switch off, confirming a name doesn't make anyone a friend",
        !error && (await friendsOf(googleLater.id)).length === 0,
        error?.message,
      );
    }

    {
      const { data, error } = await later.client.from("app_settings").select("*");
      check("Signed-in people can't read the settings", Boolean(error) || data.length === 0);
    }
    {
      await later.client.from("app_settings").update({ auto_friend_owner: true, owner_id: later.id }).eq("id", true);
      const { data } = await admin.from("app_settings").select("owner_id, auto_friend_owner").single();
      check("Signed-in people can't change the settings", data?.owner_id === owner.id && data.auto_friend_owner === false);
    }
  } finally {
    await restoreSettings();
  }
}

async function restoreSettings() {
  if (!settingsToRestore) return;
  const { error } = await admin.from("app_settings").update(settingsToRestore).eq("id", true);
  if (error) console.log(`Couldn't put the app settings back: ${error.message}`);
  else settingsToRestore = null;
}

async function cleanUp() {
  await restoreSettings();
  await restoreMixTracking();
  await restoreRevealTracking();
  for (const id of createdUserIds) await removePhotos(id);
  for (const id of createdUserIds) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) console.log(`Couldn't delete test account ${id}: ${error.message}`);
  }
  // After the accounts, as a prompt with answers can't be deleted.
  const promptsLeft = createdPromptIds.length - (await removePrompts(createdPromptIds));
  if (createdUserIds.length === 0) return;
  const count = async (table, column) =>
    (await admin.from(table).select("*", { count: "exact", head: true }).in(column, createdUserIds)).count;
  const { count: groupsLeft } = await admin
    .from("groups")
    .select("*", { count: "exact", head: true })
    .like("name", `${TEST_GROUP_PREFIX}%`);
  console.log(
    `\nTidied up: test accounts deleted (profiles left: ${await count("profiles", "id")}, picks left: ${await count("picks", "user_id")}, friendships left: ${await count("friendships", "user_id")}, friend requests left: ${await count("friend_requests", "from_id")}, notification devices left: ${await count("push_subscriptions", "user_id")}, test groups left: ${groupsLeft}, test prompts left: ${promptsLeft}).`,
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
