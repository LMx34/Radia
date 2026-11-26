// Makes an account the app owner. The owner is stored in app_settings, and
// while its switch (auto_friend_owner) is on, every new account becomes the
// owner's friend automatically.
//
// With --friend-everyone, it also makes every existing account the owner's
// friend (and only the owner's: nobody else becomes friends, and nobody is
// put in a group). It never deletes anything, and it counts everything
// before and after to show that.
//
// Usage:
//   node scripts/set-owner.mjs --owner <user id> [--friend-everyone] [--live] [--dry-run]
//
// The user id is on Supabase's Authentication → Users page. Without --live
// it changes the TEST database (like npm run dev); --dry-run changes nothing.

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";

const { values: options } = parseArgs({
  options: {
    owner: { type: "string" },
    "friend-everyone": { type: "boolean", default: false },
    live: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
  },
});

function readEnvFile(name) {
  const file = fileURLToPath(new URL(`../${name}`, import.meta.url));
  return existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
}
const liveEnv = readEnvFile(".env.local");
const env = options.live ? liveEnv : { ...liveEnv, ...readEnvFile(".env.development.local") };
const IS_LIVE = env.NEXT_PUBLIC_SUPABASE_URL === liveEnv.NEXT_PUBLIC_SUPABASE_URL;
if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
  console.error("The Supabase settings are missing from .env.development.local or .env.local.");
  process.exit(1);
}
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.owner ?? "")) {
  console.error("Please give the owner's user id: --owner <user id>");
  process.exit(1);
}

const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function count(table) {
  const { count: rows, error } = await admin.from(table).select("*", { count: "exact", head: true });
  if (error) throw new Error(`Couldn't count ${table}: ${error.message}`);
  return rows;
}

async function snapshot() {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw new Error(`Couldn't list accounts: ${error.message}`);
  return {
    accounts: data.users.length,
    profiles: await count("profiles"),
    picks: await count("picks"),
    comments: await count("comments"),
    friendships: await count("friendships"),
    groups: await count("groups"),
    "group members": await count("group_members"),
  };
}

async function friendsOf(personId) {
  const { data, error } = await admin.from("friendships").select("friend_id").eq("user_id", personId);
  if (error) throw new Error(`Couldn't read friendships: ${error.message}`);
  return new Set(data.map((row) => row.friend_id));
}

const ownerId = options.owner;
console.log(`${options["dry-run"] ? "DRY RUN on" : "Changing"} the ${IS_LIVE ? "LIVE" : "TEST"} database.\n`);

const { data: owner, error: ownerError } = await admin
  .from("profiles")
  .select("id, display_name, created_at")
  .eq("id", ownerId)
  .maybeSingle();
if (ownerError || !owner) {
  console.error(`No account with that id (${ownerError?.message ?? "not found"}).`);
  process.exit(1);
}
console.log(`Owner: "${owner.display_name}", joined ${owner.created_at.slice(0, 10)}`);

const before = await snapshot();
console.log("Before:", JSON.stringify(before));

const { data: profiles, error: profilesError } = await admin.from("profiles").select("id");
if (profilesError) throw new Error(`Couldn't read profiles: ${profilesError.message}`);
const ownersFriends = await friendsOf(ownerId);
const newFriends = profiles.map((profile) => profile.id).filter((id) => id !== ownerId && !ownersFriends.has(id));

if (options["dry-run"]) {
  console.log(`\nWould set the owner (switch on)${options["friend-everyone"] ? `, and make ${newFriends.length} account(s) the owner's friend` : ""}. Nothing changed.`);
  process.exit(0);
}

const { error: settingsError } = await admin
  .from("app_settings")
  .update({ owner_id: ownerId, auto_friend_owner: true })
  .eq("id", true);
if (settingsError) throw new Error(`Couldn't save the owner: ${settingsError.message}`);
console.log("\nSaved the owner in app_settings, with automatic friending switched on.");

if (options["friend-everyone"] && newFriends.length > 0) {
  const rows = newFriends.flatMap((id) => [
    { user_id: ownerId, friend_id: id },
    { user_id: id, friend_id: ownerId },
  ]);
  const { error } = await admin
    .from("friendships")
    .upsert(rows, { onConflict: "user_id,friend_id", ignoreDuplicates: true });
  if (error) throw new Error(`Couldn't add the friendships: ${error.message}`);
  console.log(`Made ${newFriends.length} account(s) the owner's friend.`);
}

const after = await snapshot();
console.log("After: ", JSON.stringify(after));

// Checks: nothing deleted, and (with --friend-everyone) everyone is the
// owner's friend, with no other new friendships.
const problems = [];
for (const key of ["accounts", "profiles", "picks", "comments", "groups", "group members"]) {
  if (after[key] !== before[key]) problems.push(`${key} changed from ${before[key]} to ${after[key]}`);
}
const { data: settings } = await admin.from("app_settings").select("owner_id, auto_friend_owner").single();
if (settings?.owner_id !== ownerId || settings.auto_friend_owner !== true) problems.push("the owner setting didn't save");
if (options["friend-everyone"]) {
  const expected = before.friendships + newFriends.length * 2;
  if (after.friendships !== expected) problems.push(`expected ${expected} friendship rows, found ${after.friendships}`);
  const nowFriends = await friendsOf(ownerId);
  const missing = profiles.filter((profile) => profile.id !== ownerId && !nowFriends.has(profile.id));
  if (missing.length > 0) problems.push(`${missing.length} account(s) aren't the owner's friend`);
}
console.log(problems.length === 0 ? "\nAll good: nothing was deleted." : `\nPROBLEMS: ${problems.join("; ")}`);
process.exitCode = problems.length === 0 ? 0 : 1;
