import "server-only";
import webpush from "web-push";
import {
  LAST_CALL_HOURS_BEFORE_REVEAL,
  NOTIFICATIONS_CONTACT,
  REMINDER_HOURS_BEFORE_REVEAL,
  REVEAL_SCHEDULE,
} from "@/config";
import { logError } from "@/lib/db/errors";
import { callRpc } from "@/lib/db/rpc";
import { createAdminClient } from "@/lib/supabase/admin";
import { describeClock, weeklyTimesAround } from "@/features/reveal/weekly-time";

// Notifications (Stage 6). The app's server sends them to people's phones
// and computers through each device's notification service (Apple's,
// Google's, Mozilla's or Microsoft's), encrypted so only that device can
// read them. The device's service worker (public/sw.js) shows them.

// The kinds people can switch on and off (Settings). "test" is the button
// in Settings, which ignores the switches.
export const NOTIFICATION_KINDS = ["reminder", "reveal", "friend_request", "request_accepted", "group_add", "comment", "golden_record", "mix"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export type PushMessage = {
  title: string;
  body: string;
  url: string; // the page to open when it's tapped
  tag: string; // a newer notification with the same tag replaces the older one
};

// How many of someone's friends have picked for the upcoming reveal, and the
// names of up to three of them, closest first (reminder_friends in the
// database works out who's closest). A count of 0 means they have friends,
// but none has picked.
export type FriendsPicked = { count: number; names: string[] };

// "your friend Sam has", "2 of your friends have: Sam and Mia" or "7 of your
// friends have, including Sam, Mia and Jo".
function whoHasPicked({ count, names }: FriendsPicked): string {
  const shown = names.map(oneLine);
  if (count === 1) return `your friend ${shown[0]} has`;
  const list = [shown.slice(0, -1).join(", "), shown.at(-1)].filter(Boolean).join(" and ");
  return `${count} of your friends have${count > shown.length ? ", including" : ":"} ${list}`;
}

// What each notification says (Lewis's words, and Ben's for the two pick
// reminders when they mention friends). Without `friends` (the person has
// none, or they couldn't be looked up) the reminders keep their plain words.
export const MESSAGES = {
  reminder: (revealAt: number, friends?: FriendsPicked): PushMessage => {
    const time = describeClock(revealAt, REVEAL_SCHEDULE.timeZone);
    let body = `Don’t forget to submit your song of the week before ${time} today :)`;
    if (friends?.count === 0) {
      body = `You still haven’t picked your song of the week, and neither have your friends. Be the first to lock in before ${time}!`;
    } else if (friends) {
      body = `You still haven’t picked your song of the week, but ${whoHasPicked(friends)}. Get yours in before ${time}!`;
    }
    return { title: "Radia", body, url: "/pick", tag: "reminder" };
  },
  reveal: (): PushMessage => ({
    title: "Radia",
    body: "They’re out! Come and see what songs your friends have been loving this week",
    url: "/feed?reveal=1",
    tag: "reveal",
  }),
  friendRequest: (name: string, personId: string): PushMessage => ({
    title: "Radia",
    body: `${name} sent you a friend request`,
    url: "/people",
    tag: `friend-request-${personId}`,
  }),
  requestAccepted: (name: string, personId: string): PushMessage => ({
    title: "Radia",
    body: `${name} accepted your friend request`,
    url: `/people/${personId}`,
    tag: `accepted-${personId}`,
  }),
  // A friend put you in a group (Lewis, 2 January 2027). Each time has its own
  // tag, so being added again is never missed. Without the group's name (it
  // couldn't be read) it says "a group".
  groupAdd: (name: string, group: string | null, groupId: string, at: number): PushMessage => ({
    title: "Radia",
    body: `${name} added you to ${group === null ? "a group" : oneLine(group)}`,
    url: `/groups/${groupId}`,
    tag: `group-add-${groupId}-${at}`,
  }),
  test: (): PushMessage => ({
    title: "Radia",
    body: "Notifications are working! This is how Radia will let you know.",
    url: "/settings",
    tag: "test",
  }),
  // Each comment has its own tag, so several stack rather than replacing
  // each other.
  comment: (name: string, text: string, pickId: string, commentId: string): PushMessage => ({
    title: "Radia",
    body: `${name} commented on your song: ${startOf(text)}`,
    url: `/posts/${pickId}`,
    tag: `comment-${commentId}`,
  }),
  // A reply to your comment (Lewis, 20 December 2026), on a post or a Midweek
  // Mix answer, so it's given the address to open. Under the comments
  // switch. Each reply has its own tag, so several stack.
  reply: (name: string, text: string, url: string, commentId: string): PushMessage => ({
    title: "Radia",
    body: `${name} replied to your comment: ${startOf(text)}`,
    url,
    tag: `reply-${commentId}`,
  }),
  // The last call (Ben, 26 December 2026): 24 hours before the reveal, to
  // people who haven't picked. Under the reminder switch.
  lastCall: (friends?: FriendsPicked): PushMessage => {
    let body = "There are less than 24 hours left until the final reveal. Get your picks in now.";
    if (friends?.count === 0) {
      body =
        "You haven’t picked your song of the week yet, and neither have your friends. Be the first to lock in! Less than 24 hours left.";
    } else if (friends) {
      body = `You haven’t picked your song of the week yet, but ${whoHasPicked(friends)}. Less than 24 hours left!`;
    }
    return { title: "Radia", body, url: "/pick", tag: "last-call" };
  },
  // The Midweek Mix opening (quoting the prompt on one line) and closing
  // (Ben, 26 December 2026; the closing one's words are Lewis's, 30 December
  // 2026). Under the Midweek Mix switch.
  mixOpen: (prompt: string): PushMessage => ({
    title: "Radia",
    body: `Midweek Mix is out! Submit your answer to the prompt: “${oneLine(prompt)}”`,
    url: "/mix",
    tag: "mix-open",
  }),
  mixClosed: (): PushMessage => ({
    title: "Midweek Mix",
    body: "Submissions have closed. Check out what your friends answered.",
    url: "/mix",
    tag: "mix-closed",
  }),
  // Someone gave your song their golden record (Ben, 1 January 2027). Each
  // giver has their own tag, so several stack.
  goldenRecord: (name: string, pickId: string, giverId: string): PushMessage => ({
    title: "Radia",
    body: `${name} made your song their golden record`,
    url: `/posts/${pickId}`,
    tag: `golden-record-${pickId}-${giverId}`,
  }),
};

// The one-off announcement (sendAnnouncement), in Lewis's words: an app
// update sent once to every device, whatever its switches say. Its name is
// its row in sent_announcements, so a new announcement needs a new name.
export const ANNOUNCEMENT = {
  name: "midweek-mix-launch",
  message: {
    title: "Radia",
    body: "A new way to share music, check out the first Midweek Mix!",
    url: "/mix",
    tag: "announcement-midweek-mix-launch",
  } satisfies PushMessage,
};

// The start of a comment (or of something longer), on one line: at most 40
// characters, or `most`, as people see them (an emoji, a flag or an accented letter is one, and is never cut in
// half), then "…" if there was more.
const COMMENT_START = 40;
const characters = new Intl.Segmenter("en", { granularity: "grapheme" });

// Text on one line: runs of spaces and line breaks become one space.
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function startOf(text: string, most = COMMENT_START): string {
  const tidied = oneLine(text);
  const shown = Array.from(characters.segment(tidied), ({ segment }) => segment);
  if (shown.length <= most) return tidied;
  return `${shown.slice(0, most).join("").trimEnd()}…`;
}

type Keys = { publicKey: string; privateKey: string; cronSecret: string };

// The keys live in the database's Vault (see scripts/setup/notifications.mjs).
// They're read once per server, and again later if they weren't there yet.
let keys: Promise<Keys | null> | null = null;

export function getNotificationKeys(): Promise<Keys | null> {
  keys ??= loadKeys().then(
    (found) => {
      if (!found) keys = null;
      return found;
    },
    (error: unknown) => {
      keys = null;
      throw error;
    },
  );
  return keys;
}

async function loadKeys(): Promise<Keys | null> {
  const { data, error } = await createAdminClient().rpc("notification_keys");
  if (error) {
    console.error("Loading the notification keys failed:", error.code, error.message);
    return null;
  }
  const row = data?.[0];
  if (!row?.vapid_public_key || !row.vapid_private_key || !row.cron_secret) return null;
  return { publicKey: row.vapid_public_key, privateKey: row.vapid_private_key, cronSecret: row.cron_secret };
}

// Notification services keep trying an undelivered notification (a phone
// that's off, say) for this long, unless told otherwise.
const TIME_TO_LIVE_SECONDS = 12 * 60 * 60;
const SEND_TIMEOUT_MS = 10_000;

type Device = { endpoint: string; p256dh: string; auth: string; user_id: string };

// Sends a message to every device of these people (or of everyone) who
// have this kind of notification switched on (the test button,
// announcements and the weekly report ignore the switches). Devices whose notification
// service says they've gone (turned off, or the app was deleted) are
// forgotten. Returns how many devices it reached, or 0 if notifications
// couldn't be sent at all (the problem is logged). For friend requests and
// the test button, where there's nobody to retry.
export async function sendNotifications(
  people: string[] | "everyone",
  kind: NotificationKind | "test" | "report",
  message: PushMessage,
  options: { timeToLiveSeconds?: number } = {},
): Promise<number> {
  try {
    return await sendOrThrow(people, kind, message, options);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 0;
  }
}

// The same, but if notifications can't be sent at all (not set up, or the
// devices or switches couldn't be read) it throws, so the weekly ones can be
// tried again at the next check instead of being recorded as sent. The
// message can be a function of the person, when each gets their own words (or
// several messages each).
async function sendOrThrow(
  people: string[] | "everyone",
  kind: NotificationKind | "test" | "announcement" | "report",
  message: PushMessage | ((userId: string) => PushMessage | PushMessage[]),
  { timeToLiveSeconds = TIME_TO_LIVE_SECONDS }: { timeToLiveSeconds?: number } = {},
): Promise<number> {
  if (people !== "everyone" && people.length === 0) return 0;
  const found = await getNotificationKeys();
  if (!found) throw new Error("Notifications aren't set up yet: run npm run notifications:setup.");

  const admin = createAdminClient();
  const devicesQuery = admin.from("push_subscriptions").select("endpoint, p256dh, auth, user_id");
  const { data: devices, error } = await (people === "everyone" ? devicesQuery : devicesQuery.in("user_id", people));
  if (error) throw new Error(`Loading devices for notifications failed: ${error.code} ${error.message}`);

  // People who've switched this kind off. (No settings row means all on.)
  let switchedOff = new Set<string>();
  if (kind !== "test" && kind !== "announcement" && kind !== "report") {
    const { data: settings, error: settingsError } = await admin
      .from("notification_settings")
      .select("user_id")
      .eq(kind, false);
    if (settingsError) {
      throw new Error(`Loading notification settings failed: ${settingsError.code} ${settingsError.message}`);
    }
    switchedOff = new Set(settings.map((row) => row.user_id));
  }

  const messagesFor = (userId: string) => [typeof message === "function" ? message(userId) : message].flat();
  const deliveries = devices
    .filter((device) => !switchedOff.has(device.user_id))
    .flatMap((device) => messagesFor(device.user_id).map((one) => ({ device, payload: JSON.stringify(one) })));
  const outcomes = await Promise.all(
    deliveries.map(({ device, payload }) => deliver(device, payload, found, timeToLiveSeconds)),
  );

  const gone = [...new Set(deliveries.filter((_, index) => outcomes[index] === "gone").map(({ device }) => device.endpoint))];
  if (gone.length > 0) {
    const { error: removeError } = await admin.from("push_subscriptions").delete().in("endpoint", gone);
    if (removeError) console.error("Forgetting old devices failed:", removeError.code, removeError.message);
  }
  return outcomes.filter((outcome) => outcome === "sent").length;
}

async function deliver(
  device: Device,
  payload: string,
  found: Keys,
  timeToLiveSeconds: number,
): Promise<"sent" | "gone" | "failed"> {
  try {
    const request = webpush.generateRequestDetails(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      payload,
      {
        vapidDetails: { subject: NOTIFICATIONS_CONTACT, publicKey: found.publicKey, privateKey: found.privateKey },
        TTL: Math.max(0, Math.floor(timeToLiveSeconds)),
        contentEncoding: "aes128gcm",
        urgency: "high",
      },
    );
    // fetch works out the length itself.
    const headers = Object.fromEntries(
      Object.entries(request.headers)
        .filter(([name]) => name.toLowerCase() !== "content-length")
        .map(([name, value]) => [name, String(value)]),
    );
    const response = await fetch(request.endpoint, {
      method: request.method,
      headers,
      body: request.body ? new Uint8Array(request.body) : null,
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (response.ok) return "sent";
    if (response.status === 404 || response.status === 410) return "gone";
    console.error(`A notification service said no: ${response.status} ${(await response.text()).slice(0, 200)}`);
    return "failed";
  } catch (error) {
    console.error("Sending a notification failed:", error instanceof Error ? error.message : error);
    return "failed";
  }
}

// The scheduled notifications, called by the database's timer every 15
// minutes (see src/app/api/notifications/scheduled). Each is sent once:
//   - the reveal, in the hour after each reveal;
//   - the reminder, in the hour after it's due (3 hours before the reveal),
//     to people who haven't picked a song for that reveal yet;
//   - the last call, from 24 hours before the reveal until the reminder takes
//     over, to the same people (lastCallDue);
//   - the Midweek Mix's "out", the morning after it opens, and "closed", as
//     it closes (mixNotificationsDue), to everyone;
//   - golden records that have stood for 15 minutes, to each song's owner.
// The hour leaves room for a missed check or two. `onlyFor` is for tests.
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const WINDOW_MS = HOUR;

export type ScheduledResult = {
  reveal?: number | "already sent";
  reminder?: number | "already sent";
  lastCall?: number | "already sent";
  mixOpen?: number | "already sent";
  mixClosed?: number | "already sent";
  goldenRecords?: number; // only when some were due
};

// The last call (`next`, the reveal it's about) is due from 24 hours before
// the reveal until the Sunday reminder is due. It isn't held to an hour, so a
// late check, or the first check after a release on a Saturday afternoon,
// still sends it.

export function lastCallDue(now: number, next: number): number | undefined {
  const from = next - LAST_CALL_HOURS_BEFORE_REVEAL * HOUR;
  const until = next - REMINDER_HOURS_BEFORE_REVEAL * HOUR;
  return now >= from && now < until ? next : undefined;
}

// The Midweek Mix's "out" goes out at 8am Brisbane time, the morning after it
// opens (Tuesday 00:00), so nobody is woken at midnight. "Closed" goes out as
// it closes (Friday 23:59:59), at the timer's next check: Lewis's choice, 30
// December 2026 (it used to wait for 8am too).
const MIX_MORNING_HOUR = 8;
const MIX_TIME_ZONE = "Australia/Brisbane";
const MIX_CLOSED_WINDOW_MS = 12 * HOUR;
const CLOCK = new Intl.DateTimeFormat("en-GB", {
  timeZone: MIX_TIME_ZONE,
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
  hourCycle: "h23",
});

// The first 8am Brisbane time at or after `time`. (Brisbane has no daylight
// saving, so a day is always 24 hours there.)
export function morningAfter(time: number): number {
  const parts = CLOCK.formatToParts(time);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((piece) => piece.type === type)?.value ?? 0);
  const sinceMidnight = ((part("hour") * 60 + part("minute")) * 60 + part("second")) * 1000 + (time % 1000 + 1000) % 1000;
  const morning = time - sinceMidnight + MIX_MORNING_HOUR * HOUR;
  return morning >= time ? morning : morning + DAY;
}

function brisbaneHour(time: number): number {
  return Number(CLOCK.formatToParts(time).find((piece) => piece.type === "hour")?.value ?? 0);
}

export type MixPromptTimes = { id: string; prompt: string; opens_at: string | null; closes_at: string | null };

// Which Midweek Mix notifications are due for the current prompt:
//   - "out" from the morning after it opens until it closes, but never between
//     midnight and 8am, as a prompt can be confirmed late, at any hour;
//   - "closed" for 12 hours from the moment it closes, so a late release
//     never sends a stale one.
export function mixNotificationsDue(
  prompt: MixPromptTimes | null,
  now: number,
): { open?: MixPromptTimes; closed?: MixPromptTimes } {
  const opens = prompt?.opens_at ? Date.parse(prompt.opens_at) : Number.NaN;
  const closes = prompt?.closes_at ? Date.parse(prompt.closes_at) : Number.NaN;
  if (!prompt || Number.isNaN(opens) || Number.isNaN(closes)) return {};
  const due: { open?: MixPromptTimes; closed?: MixPromptTimes } = {};
  if (now >= morningAfter(opens) && now < closes && brisbaneHour(now) >= MIX_MORNING_HOUR) due.open = prompt;
  if (now >= closes && now < closes + MIX_CLOSED_WINDOW_MS) due.closed = prompt;
  return due;
}

// Which weekly notifications are due at `now`, and for which reveal:
//   - the reveal, in the hour after it (`previous`);
//   - the reminder, in the hour after it's due (`reminderHours` before the
//     next reveal), and never once that reveal has happened.
export function dueNotifications(
  now: number,
  previous: number,
  next: number,
  reminderHours: number,
): { reveal?: number; reminder?: number } {
  const due: { reveal?: number; reminder?: number } = {};
  if (now >= previous && now - previous < WINDOW_MS) due.reveal = previous;
  const reminderAt = next - reminderHours * HOUR;
  if (now >= reminderAt && now - reminderAt < WINDOW_MS && now < next) due.reminder = next;
  return due;
}

export async function sendScheduledNotifications(now: number, onlyFor?: string[]): Promise<ScheduledResult> {
  const { previous, next } = weeklyTimesAround(now, REVEAL_SCHEDULE);
  const due = dueNotifications(now, previous, next, REMINDER_HOURS_BEFORE_REVEAL);
  const result: ScheduledResult = {};

  if (due.reveal !== undefined) {
    result.reveal = await sendOnce("reveal", due.reveal, () =>
      sendOrThrow(onlyFor ?? "everyone", "reveal", MESSAGES.reveal()),
    );
  }

  if (due.reminder !== undefined) {
    const revealAt = due.reminder;
    // Not worth delivering once the reveal has happened.
    result.reminder = await sendOnce("reminder", revealAt, () =>
      sendPickReminder(now, revealAt, (friends) => MESSAGES.reminder(revealAt, friends), onlyFor),
    );
  }

  const lastCall = lastCallDue(now, next);
  if (lastCall !== undefined) {
    result.lastCall = await sendOnce("last_call", lastCall, () =>
      sendPickReminder(now, lastCall, MESSAGES.lastCall, onlyFor),
    );
  }

  // The Midweek Mix. If the prompt can't be looked up, the weekly ones above
  // have still gone, and nothing about the mix is recorded, so the next
  // check tries again.
  const prompt = await currentMixPrompt(now);
  const mix = mixNotificationsDue(prompt, now);
  if (mix.open) {
    const { prompt: text, opens_at, closes_at } = mix.open;
    result.mixOpen = await sendOnce("mix_open", Date.parse(opens_at!), () =>
      sendOrThrow(onlyFor ?? "everyone", "mix", MESSAGES.mixOpen(text), {
        timeToLiveSeconds: (Date.parse(closes_at!) - now) / 1000,
      }),
    );
  }
  if (mix.closed) {
    const { opens_at } = mix.closed;
    result.mixClosed = await sendOnce("mix_closed", Date.parse(opens_at!), () =>
      sendOrThrow(onlyFor ?? "everyone", "mix", MESSAGES.mixClosed()),
    );
  }

  // Last, so nothing above ever waits for, or is stopped by, golden records.
  const goldenRecords = await sendGoldenRecords(now, onlyFor);
  if (goldenRecords !== undefined) result.goldenRecords = goldenRecords;
  return result;
}

// Tells each song's owner who gave it their golden record. The database says
// which are due (claim_golden_record_notifications: chosen 15 minutes to 12
// hours ago, and never announced before) and records them as announced in the
// same step, so two checks at once can't both send one. If sending can't
// start, they're given back for the next check. Undefined when none were due,
// or they couldn't be checked (logged; the next check tries again).
async function sendGoldenRecords(now: number, onlyFor?: string[]): Promise<number | undefined> {
  const admin = createAdminClient();
  const claimed = await callRpc(admin, "claim_golden_record_notifications", { p_now: new Date(now).toISOString() }).then(
    (rows) => rows ?? [],
    (error: unknown) => {
      logError(error, "Checking for golden records to announce failed:");
      return [];
    },
  );
  const release = async (rows: typeof claimed) => {
    if (rows.length === 0) return;
    await callRpc(admin, "release_golden_record_notifications", {
      p_pick_ids: rows.map((row) => row.pick_id),
      p_giver_ids: rows.map((row) => row.giver_id),
    }).catch((error: unknown) => logError(error, "Giving golden records back for the next check failed:"));
  };

  const due = claimed.filter((row) => !onlyFor || onlyFor.includes(row.owner_id));
  await release(claimed.filter((row) => !due.includes(row)));
  if (due.length === 0) return undefined;
  try {
    return await sendOrThrow([...new Set(due.map((row) => row.owner_id))], "golden_record", (userId) =>
      due
        .filter((row) => row.owner_id === userId)
        .map((row) => MESSAGES.goldenRecord(row.giver_name, row.pick_id, row.giver_id)),
    );
  } catch (problem) {
    await release(due);
    throw problem;
  }
}

// The last call and the Sunday reminder: to everyone who hasn't picked for
// this reveal, each told about their own friends. It expires at the reveal.
async function sendPickReminder(
  now: number,
  revealAt: number,
  messageFor: (friends?: FriendsPicked) => PushMessage,
  onlyFor?: string[],
): Promise<number> {
  const people = await peopleWithoutAPick(revealAt, onlyFor);
  const friends = await friendsWhoPicked(revealAt, people);
  return sendOrThrow(people, "reminder", (userId) => messageFor(friends.get(userId)), {
    timeToLiveSeconds: (revealAt - now) / 1000,
  });
}

// For each of these people with at least one friend, which friends have
// picked for this reveal. Never throws: if it can't be looked up, that's
// logged and the reminders go out with their plain words.
async function friendsWhoPicked(revealAt: number, people: string[]): Promise<Map<string, FriendsPicked>> {
  if (people.length === 0) return new Map();
  try {
    const rows = await callRpc(createAdminClient(), "reminder_friends", {
      p_reveal_at: new Date(revealAt).toISOString(),
      p_people: people,
    });
    return new Map(rows.map((row) => [row.user_id, { count: row.friends_picked, names: row.names }]));
  } catch (error) {
    logError(error, "Looking up friends for the pick reminders failed:");
    return new Map();
  }
}

// The current Midweek Mix prompt: the opened one with the latest opens_at
// (the secret key sees drafts and prompts that haven't opened yet, so they're
// left out here), or null if there's none or it couldn't be looked up (logged).
async function currentMixPrompt(now: number): Promise<MixPromptTimes | null> {
  const { data, error } = await createAdminClient()
    .from("mix_prompts")
    .select("id, prompt, opens_at, closes_at")
    .eq("confirmed", true)
    .lte("opens_at", new Date(now).toISOString())
    .order("opens_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("Loading the current Midweek Mix for notifications failed:", error.code, error.message);
    return null;
  }
  return data ?? null;
}

// Records the notification as sent first, so two checks at once can't both
// send it. If sending fails, the record is removed so the next check tries
// again.
async function sendOnce(
  kind: "reveal" | "reminder" | "last_call" | "mix_open" | "mix_closed",
  // The reveal it's about, or for the Midweek Mix the prompt's opens_at.
  revealAt: number,
  send: () => Promise<number>,
): Promise<number | "already sent"> {
  const admin = createAdminClient();
  const record = { kind, reveal_at: new Date(revealAt).toISOString() };
  const { error } = await admin.from("sent_notifications").insert(record);
  if (error) {
    if (error.code === "23505") return "already sent";
    throw new Error(`Couldn't record the ${kind} notification: ${error.message}`);
  }
  try {
    return await send();
  } catch (problem) {
    await admin.from("sent_notifications").delete().match(record);
    throw problem;
  }
}

export type AnnouncementResult =
  | { status: "sent"; devices: number }
  // `devices` is empty (null) while another call is still sending it, or
  // if that call stopped part way or couldn't start: then check again.
  | { status: "already sent"; devices: number | null }
  | { status: "dry run"; devices: number; alreadySent: boolean };

// Sends the announcement (ANNOUNCEMENT) to every device, whatever its
// switches say, at most once ever. Called by
// src/app/api/notifications/announcement, from a GitHub Actions schedule.
//
// Like sendOnce, it records the announcement in sent_announcements *before*
// sending, so a second call, a retry or two calls at once find the record
// and send nothing. If sending can't start at all (no keys, or the devices
// couldn't be read), nothing has reached anyone, so the record is removed
// again for a later call to try. Once delivery has started, the record
// stays, even if some devices weren't reached: never twice beats everyone.
//
// A dry run sends and records nothing: it checks the keys can be read and
// says how many devices it would reach, and whether it has already gone.
export async function sendAnnouncement({ dryRun = false } = {}): Promise<AnnouncementResult> {
  const admin = createAdminClient();
  const { name, message } = ANNOUNCEMENT;

  if (dryRun) {
    if (!(await getNotificationKeys())) {
      throw new Error("Notifications aren't set up yet: run npm run notifications:setup.");
    }
    const [devices, record] = await Promise.all([
      admin.from("push_subscriptions").select("endpoint"),
      admin.from("sent_announcements").select("announcement").eq("announcement", name).maybeSingle(),
    ]);
    if (devices.error) throw new Error(`Couldn't load devices: ${devices.error.message}`);
    if (record.error) throw new Error(`Couldn't check the announcement: ${record.error.message}`);
    return { status: "dry run", devices: devices.data.length, alreadySent: record.data !== null };
  }

  const { error } = await admin.from("sent_announcements").insert({ announcement: name });
  if (error) {
    if (error.code !== "23505") throw new Error(`Couldn't record the announcement: ${error.message}`);
    // How far the call that recorded it got (null if it hasn't finished).
    const { data: record } = await admin
      .from("sent_announcements")
      .select("devices")
      .eq("announcement", name)
      .maybeSingle();
    return { status: "already sent", devices: record?.devices ?? null };
  }

  let devices: number;
  try {
    devices = await sendOrThrow("everyone", "announcement", message);
  } catch (problem) {
    const { error: undoError } = await admin.from("sent_announcements").delete().eq("announcement", name);
    if (undoError) console.error("Couldn't clear the announcement's record:", undoError.code, undoError.message);
    throw problem;
  }

  const { error: countError } = await admin
    .from("sent_announcements")
    .update({ devices })
    .eq("announcement", name);
  if (countError) console.error("Couldn't record how many devices it reached:", countError.code, countError.message);
  return { status: "sent", devices };
}

// Everyone with notifications on somewhere who hasn't picked a song for
// this reveal.
async function peopleWithoutAPick(revealAt: number, onlyFor?: string[]): Promise<string[]> {
  const admin = createAdminClient();
  const { data: devices, error } = await admin.from("push_subscriptions").select("user_id");
  if (error) throw new Error(`Couldn't load devices: ${error.message}`);
  const people = [...new Set(devices.map((device) => device.user_id))].filter(
    (id) => !onlyFor || onlyFor.includes(id),
  );
  if (people.length === 0) return [];

  const { data: picks, error: picksError } = await admin
    .from("picks")
    .select("user_id")
    .eq("reveal_at", new Date(revealAt).toISOString())
    .in("user_id", people);
  if (picksError) throw new Error(`Couldn't load picks: ${picksError.message}`);
  const picked = new Set(picks.map((pick) => pick.user_id));
  return people.filter((id) => !picked.has(id));
}

// Tells the admins, and nobody else, that Radia Agents' weekly report is out.
// There's no switch for it, so it's sent whatever theirs say. Gives how many
// devices it reached.
export async function sendReportReady(revealDate: string, headline: string): Promise<number> {
  const { data: admins, error } = await createAdminClient().from("admins").select("user_id");
  if (error) {
    console.error("Loading the admins for a notification failed:", error.code);
    return 0;
  }
  return sendNotifications(
    admins.map((row) => row.user_id),
    "report",
    { title: "The weekly report is ready", body: startOf(headline, 200), url: `/admin/agents/reports/${revealDate}`, tag: `weekly-report-${revealDate}` },
  );
}
