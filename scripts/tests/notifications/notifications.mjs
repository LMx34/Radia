// Checks the weekly notifications Radia's server sends, without real phones.
// It pretends to be a notification service (a little web server on this
// computer), gives temporary test accounts "devices" there, asks the local
// dev server (TEST database) to send, and decrypts what arrives.
//
// Covers who gets the Saturday last call, the Sunday reminder and the
// reveal, that each goes out only once, the switches, the timer's password, and devices that have gone
// away. The test accounts, their devices
// and the record of what was sent are deleted afterwards.
//
// Run it with: npm run test:notifications   (with npm run dev running)

import { createECDH, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { testSettings } from "../../lib/env-files.mjs";

const projectDir = fileURLToPath(new URL("../../..", import.meta.url));
const require = createRequire(import.meta.url);
const ece = require("http_ece"); // web-push's own encryption library
const { weeklyTimesAround } = await import(pathToFileURL(`${projectDir}src/features/reveal/weekly-time.ts`).href);
const { REVEAL_SCHEDULE, REMINDER_HOURS_BEFORE_REVEAL, LAST_CALL_HOURS_BEFORE_REVEAL } = await import(pathToFileURL(`${projectDir}src/config.ts`).href);

// This test only runs against the TEST database (see env-files.mjs).
const env = testSettings();
const SITE = "http://localhost:3000";
const HOUR = 60 * 60 * 1000;
const PREFIX = "radia-notify-test-";
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`  ${passed ? "PASS" : "FAIL"}  ${label}${!passed && detail ? ` (${detail})` : ""}`);
}

// The pretend notification service: it keeps everything sent to it, and
// says "gone" (410) for the devices listed in `gone`.
const received = [];
const gone = new Set();
const service = createServer((request, response) => {
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    const label = request.url.split("/").at(-1);
    received.push({ label, headers: request.headers, body: Buffer.concat(chunks) });
    response.writeHead(gone.has(label) ? 410 : 201).end();
  });
});
await new Promise((resolve) => service.listen(0, "127.0.0.1", resolve));
const servicePort = service.address().port;

const people = {}; // label → { id, ecdh, auth }
const runId = randomBytes(3).toString("hex");
let revealAt;

async function person(label, { device = true, switches = null } = {}) {
  const { data, error } = await admin.auth.admin.createUser({
    email: `${PREFIX}${runId}-${label.toLowerCase()}@example.com`,
    password: randomBytes(24).toString("base64url"),
    email_confirm: true,
    user_metadata: { display_name: `Notify ${label}` },
  });
  if (error) throw new Error(`Couldn't create ${label}: ${error.message}`);
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16).toString("base64url");
  people[label] = { id: data.user.id, ecdh, auth };
  if (device) {
    // Straight into the table: the app only lets people register real
    // notification services, and this one is pretend.
    const { error: deviceError } = await admin.from("push_subscriptions").insert({
      endpoint: `http://127.0.0.1:${servicePort}/push/${label}`,
      user_id: data.user.id,
      p256dh: ecdh.getPublicKey("base64url"),
      auth,
    });
    if (deviceError) throw new Error(`Couldn't add ${label}'s device: ${deviceError.message}`);
  }
  if (switches) {
    const { error: switchError } = await admin.from("notification_settings").insert({ user_id: data.user.id, ...switches });
    if (switchError) throw new Error(`Couldn't set ${label}'s switches: ${switchError.message}`);
  }
}

function read(delivery) {
  const { ecdh, auth } = people[delivery.label];
  const text = ece.decrypt(delivery.body, { version: "aes128gcm", privateKey: ecdh, authSecret: auth }).toString("utf8");
  return JSON.parse(text);
}

async function callTimer(now, { password } = {}) {
  const { data } = await admin.rpc("notification_keys");
  const secret = password === undefined ? data[0].cron_secret : password;
  const only = Object.values(people).map((p) => p.id).join(",");
  const response = await fetch(
    `${SITE}/api/notifications/scheduled?now=${encodeURIComponent(new Date(now).toISOString())}&only=${only}`,
    { method: "POST", headers: secret === null ? {} : { Authorization: `Bearer ${secret}` } },
  );
  return { status: response.status, body: await response.json().catch(() => null) };
}

// What arrived since a point, by device.
const since = (start) => received.slice(start).map((delivery) => delivery.label).sort();

async function cleanUp() {
  service.close();
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  for (const user of data?.users ?? []) {
    if (user.email?.startsWith(PREFIX)) await admin.auth.admin.deleteUser(user.id);
  }
  if (revealAt) await admin.from("sent_notifications").delete().eq("reveal_at", new Date(revealAt).toISOString());
}

try {
  await fetch(SITE).catch(() => {
    throw new Error("The local dev server isn't running (npm run dev).");
  });
  // A reveal far in the future, so nothing real is involved.
  ({ next: revealAt } = weeklyTimesAround(Date.parse("2031-03-01T00:00:00Z"), REVEAL_SCHEDULE));
  const reminderAt = revealAt - REMINDER_HOURS_BEFORE_REVEAL * HOUR;

  console.log("Setting up test accounts and pretend devices…");
  await person("Picker"); // has picked: gets the reveal, not the reminder
  await person("Forgetful"); // hasn't picked: gets both
  await person("Quiet", { switches: { reminder: false } }); // reminder switched off
  await person("Private", { switches: { reveal: false } }); // reveal switched off
  await person("NoDevice", { device: false }); // notifications not on anywhere
  await person("Gone"); // a device that has gone away
  gone.add("Gone");
  const { error: pickError } = await admin.from("picks").insert({
    user_id: people.Picker.id,
    reveal_at: new Date(revealAt).toISOString(),
    spotify_track_id: "TestTrack0000000000001",
    track_name: "Test song",
    artist_name: "Test artist",
    album_name: "Test album",
    album_art_url: "https://i.scdn.co/image/test",
    spotify_url: "https://open.spotify.com/track/TestTrack0000000000001",
  });
  if (pickError) throw new Error(`Couldn't add Picker's pick: ${pickError.message}`);
  // Forgetful's only friend is Picker, and Private has none. (New accounts
  // may have been made the owner's friend, so that's undone first.)
  const ids = Object.values(people).map((p) => p.id);
  for (const side of ["user_id", "friend_id"]) {
    const { error } = await admin.from("friendships").delete().in(side, ids);
    if (error) throw new Error(`Couldn't clear the test accounts' friends: ${error.message}`);
  }
  const { error: friendError } = await admin.from("friendships").insert([
    { user_id: people.Forgetful.id, friend_id: people.Picker.id },
    { user_id: people.Picker.id, friend_id: people.Forgetful.id },
  ]);
  if (friendError) throw new Error(`Couldn't make Forgetful and Picker friends: ${friendError.message}`);

  console.log("\nThe timer's password");
  check("Without the password, the timer's address refuses", (await callTimer(reminderAt + 5 * 60_000, { password: null })).status === 401);
  check("With a wrong password, it refuses", (await callTimer(reminderAt + 5 * 60_000, { password: "guess" })).status === 401);
  check("...and nothing was sent", received.length === 0);

  console.log("\nThe Saturday last call");
  const lastCallAt = revealAt - LAST_CALL_HOURS_BEFORE_REVEAL * HOUR;
  {
    const start = received.length;
    const { status, body } = await callTimer(lastCallAt - HOUR);
    check("Before the last call, nothing is due", status === 200 && JSON.stringify(body) === "{}" && since(start).length === 0, JSON.stringify(body));
  }
  {
    const start = received.length;
    const { status, body } = await callTimer(lastCallAt + 5 * 60_000);
    check(
      "The last call goes to people who haven't picked, unless they've switched reminders off",
      status === 200 && body?.lastCall === 2 && JSON.stringify(since(start)) === JSON.stringify(["Forgetful", "Gone", "Private"]),
      `${JSON.stringify(body)} ${since(start).join(", ")}`,
    );
    const message = read(received.find((delivery, index) => index >= start && delivery.label === "Forgetful"));
    check(
      "It names the friend who's picked, and opens the song picker",
      message.title === "Radia" &&
        message.body === "You haven’t picked your song of the week yet, but your friend Notify Picker has. Less than 24 hours left!" &&
        message.url === "/pick",
      JSON.stringify(message),
    );
    const plain = read(received.find((delivery, index) => index >= start && delivery.label === "Private"));
    check(
      "Someone with no friends gets the plain words",
      plain.body === "There are less than 24 hours left until the final reveal. Get your picks in now.",
      JSON.stringify(plain),
    );
    const { data: stillThere } = await admin.from("push_subscriptions").select("endpoint").eq("user_id", people.Gone.id);
    check("A device the service says has gone is forgotten", stillThere?.length === 0);
  }

  console.log("\nThe Sunday reminder");
  {
    const start = received.length;
    const { status, body } = await callTimer(reminderAt - 2 * HOUR);
    check(
      "Earlier in the morning, nothing new is sent",
      status === 200 && JSON.stringify(body) === JSON.stringify({ lastCall: "already sent" }) && since(start).length === 0,
      JSON.stringify(body),
    );
  }
  {
    const start = received.length;
    const { status, body } = await callTimer(reminderAt + 5 * 60_000);
    check(
      "At reminder time it goes to people who haven't picked, unless they've switched it off",
      status === 200 && body?.reminder === 2 && JSON.stringify(since(start)) === JSON.stringify(["Forgetful", "Private"]),
      `${JSON.stringify(body)} ${since(start).join(", ")}`,
    );
    const message = read(received.find((delivery, index) => index >= start && delivery.label === "Forgetful"));
    check(
      "It names the friend who's picked, and opens the song picker",
      message.title === "Radia" &&
        message.body === "You still haven’t picked your song of the week, but your friend Notify Picker has. Get yours in before 1pm!" &&
        message.url === "/pick",
      JSON.stringify(message),
    );
    const plain = read(received.find((delivery, index) => index >= start && delivery.label === "Private"));
    check(
      "Someone with no friends gets Lewis's plain words",
      plain.body === "Don’t forget to submit your song of the week before 1pm today :)",
      JSON.stringify(plain),
    );
    const headers = received[start].headers;
    const { data: keys } = await admin.rpc("notification_keys");
    check(
      "It's signed with Radia's key, and expires before the reveal",
      headers.authorization?.startsWith("vapid t=") &&
        headers.authorization.includes(`k=${keys[0].vapid_public_key}`) &&
        Number(headers.ttl) > 0 && Number(headers.ttl) <= REMINDER_HOURS_BEFORE_REVEAL * 3600,
      `${headers.authorization?.slice(0, 20)}… ttl ${headers.ttl}`,
    );
  }
  {
    const start = received.length;
    const { body } = await callTimer(reminderAt + 20 * 60_000);
    check("A later check doesn't send it again", body?.reminder === "already sent" && since(start).length === 0, JSON.stringify(body));
  }

  console.log("\nThe reveal");
  {
    const start = received.length;
    const { body } = await callTimer(revealAt - 60_000);
    check("A minute before the reveal, nothing is due", JSON.stringify(body) === "{}" && since(start).length === 0, JSON.stringify(body));
  }
  {
    const start = received.length;
    const { status, body } = await callTimer(revealAt + 60_000);
    check(
      "At the reveal it goes to everyone with notifications on, unless they've switched it off",
      status === 200 && body?.reveal === 3 && JSON.stringify(since(start)) === JSON.stringify(["Forgetful", "Picker", "Quiet"]),
      `${JSON.stringify(body)} ${since(start).join(", ")}`,
    );
    const message = read(received.find((delivery, index) => index >= start && delivery.label === "Picker"));
    check(
      "It says Lewis's words, and opens the reveal on the Feed",
      message.title === "Radia" &&
        message.body === "They’re out! Come and see what songs your friends have been loving this week" &&
        message.url === "/feed?reveal=1",
      JSON.stringify(message),
    );
  }
  {
    const start = received.length;
    const { body } = await callTimer(revealAt + 15 * 60_000);
    check("A later check doesn't send it again", body?.reveal === "already sent" && since(start).length === 0, JSON.stringify(body));
  }
  {
    const start = received.length;
    const { body } = await callTimer(revealAt + 2 * HOUR);
    check("Hours later, nothing is due", JSON.stringify(body) === "{}" && since(start).length === 0, JSON.stringify(body));
  }
  check("Nobody without a device got anything", !received.some((delivery) => delivery.label === "NoDevice"));
} catch (error) {
  failures += 1;
  console.log(`\nStopped early: ${error.message}`);
} finally {
  await cleanUp();
  const { count } = await admin
    .from("push_subscriptions")
    .select("*", { count: "exact", head: true })
    .like("endpoint", "http://127.0.0.1:%");
  console.log(`\nTidied up (pretend devices left: ${count}).`);
}

console.log(failures === 0 ? "\nAll notification checks passed." : `\n${failures} notification check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
