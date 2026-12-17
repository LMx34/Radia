// Saving the latest revealed week to the person's own Spotify, on the server
// (src/features/spotify/save-week-server.ts):
// - getWeekSaveStatus(userId, target): what the Feed's or a group page's
//   button shows: hidden (switched off, not connected, a connection that
//   can't give a token, nothing to save, not a member), reconnect (no
//   playlist-modify-private), or ready with the week's reveal and the
//   remembered playlist's address if it was saved;
// - saveWeekFor(userId, target, revealAt): reads the picks with the person's
//   own login (so row-level security decides what goes to Spotify), makes a
//   private playlist the first time and reuses it after, remembers it only
//   once it was made, logs each successful save, and records one timing
//   (spotify-save-week-server) after each save that asks Spotify.
//
// The person's own login (createClient) is a second fake Supabase, holding
// only what row-level security would let them read; the secret key's client
// (createAdminClient) is the usual fake, holding everything. So a pick that
// reaches Spotify through the secret key shows up as one they couldn't see.
// Spotify is a stand-in (save-week-kit.ts); the connection (session.ts) and
// startServerTiming are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getWeekSaveStatus, saveWeekFor, type WeekTarget } from "@/features/spotify/save-week-server";
import { createFakeSupabase, fake } from "../support/fake-supabase";
import { testUser } from "../support/user";
import { connectionsTable, switchOff, switchOn, type ConnectionsTable, type Row } from "./kit";
import { ALL_SCOPES, DAY, connectionRow, tokenFor } from "./listening-kit";
import {
  NEW_PLAYLIST_IDS,
  NOT_FOUND,
  QUOTA,
  RATE_LIMITED,
  SERVER_ERROR,
  UNAUTHORISED,
  answer,
  fakeSpotifyWeb,
  playlistIdOf,
  tableOn,
  timingsOn,
  urisOf,
  type SpotifyWeb,
  type Table,
  type WebReply,
} from "./save-week-kit";

// The person's own login: a separate fake from the secret key's.
const own = vi.hoisted(() => ({ db: null as unknown as import("../support/fake-supabase").FakeSupabase }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => own.db.client }));

// Tuesday 22 December 2026, 4:07pm in Brisbane. The latest reveal was Sunday
// 20 December at 1pm Brisbane time; the next is Sunday 27 December.
const NOW = Date.parse("2026-12-22T06:07:00.000Z");
const PREV = "2026-12-20T03:00:00.000Z";
const NEXT = "2026-12-27T03:00:00.000Z";
const OLDER = "2026-12-13T03:00:00.000Z";

const ME = testUser.id;
const FRIEND = "22222222-2222-4222-8222-222222222222";
const MATE = "33333333-3333-4333-8333-333333333333";
const FRIEND_TOO = "55555555-5555-4555-8555-555555555555"; // a friend who is also in the group
const STRANGER = "44444444-4444-4444-8444-444444444444";
const GROUP = "99999999-9999-4999-8999-999999999999";
const OTHER_GROUP = "88888888-8888-4888-8888-888888888888"; // one ME isn't in
const SECRET_CAPTION = "a caption nobody outside Radia should see";

const FEED: WeekTarget = { kind: "feed" };
const IN_GROUP: WeekTarget = { kind: "group", groupId: GROUP };
const NOT_MY_GROUP: WeekTarget = { kind: "group", groupId: OTHER_GROUP };

// A valid Spotify track ID (22 letters and digits), and its URI.
const tid = (n: number) => `Trk${String(n).padStart(19, "0")}`;
const uri = (n: number) => `spotify:track:${tid(n)}`;

const pick = (userId: string, n: number, createdAt: string, revealAt = PREV, changes: Row = {}): Row => ({
  id: `${userId.slice(0, 8)}-${n}-${revealAt}`,
  user_id: userId,
  reveal_at: revealAt,
  spotify_track_id: tid(n),
  created_at: createdAt,
  updated_at: createdAt,
  caption: SECRET_CAPTION,
  track_name: `Song ${n}`,
  artist_name: `Artist ${n}`,
  ...changes,
});

// The week's picks. The Feed's order is when each person first picked.
const FRIEND_PICK = pick(FRIEND, 2, "2026-12-14T09:00:00.000Z"); // first, the Feed's song 2
const MY_PICK = pick(ME, 1, "2026-12-15T01:00:00.000Z");
const MATE_PICK = pick(MATE, 3, "2026-12-16T00:00:00.000Z");
const FRIEND_TOO_PICK = pick(FRIEND_TOO, 2, "2026-12-17T00:00:00.000Z"); // the same song as FRIEND's
// Picks that must never go to Spotify for this week.
const STRANGER_PICK = pick(STRANGER, 9, "2026-12-14T00:00:00.000Z"); // not connected to ME
const MY_UPCOMING_PICK = pick(ME, 8, "2026-12-21T00:00:00.000Z", NEXT); // for the reveal still to come
const FRIEND_OLDER_PICK = pick(FRIEND, 7, "2026-12-07T00:00:00.000Z", OLDER); // last week's

// Everything in the database, and what ME's own login can read of it.
const ALL_PICKS = [MATE_PICK, STRANGER_PICK, FRIEND_TOO_PICK, MY_UPCOMING_PICK, MY_PICK, FRIEND_OLDER_PICK, FRIEND_PICK];
const VISIBLE_PICKS = ALL_PICKS.filter((row) => row !== STRANGER_PICK);

const membership = (groupId: string, userId: string): Row => ({ group_id: groupId, user_id: userId, joined_at: "2026-11-01T00:00:00.000Z" });
const groupRow = (id: string, name: string, members: string[]): Row => ({
  id,
  name,
  colour: "mint",
  created_by: members[0],
  // As an embedded select would give them too.
  group_members: members.map((userId) => ({ ...membership(id, userId), member: { id: userId } })),
});
const MY_GROUP = groupRow(GROUP, "Sunday Club", [ME, MATE, FRIEND_TOO]);
const SOMEONE_ELSES_GROUP = groupRow(OTHER_GROUP, "Not yours", [MATE, STRANGER]);
const ALL_MEMBERSHIPS = [
  ...[ME, MATE, FRIEND_TOO].map((userId) => membership(GROUP, userId)),
  ...[MATE, STRANGER].map((userId) => membership(OTHER_GROUP, userId)),
];

let web: SpotifyWeb;
let connections: ConnectionsTable;
let playlists: Table;
let saves: Table;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("DEV_REVEAL_EVERY_MINUTES", undefined);
  switchOn();
  own.db = createFakeSupabase();
  web = fakeSpotifyWeb();
  connections = connectionsTable();
  playlists = tableOn(fake(), "spotify_week_playlists", { key: ["user_id", "reveal_at", "group_id"] });
  saves = tableOn(fake(), "spotify_week_saves", { autoId: true });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

// The picks and groups: everything on the secret key's client, and only what
// row-level security shows ME on their own login.
function picks({ visible = VISIBLE_PICKS, all = ALL_PICKS }: { visible?: Row[]; all?: Row[] } = {}) {
  tableOn(own.db, "picks", { rows: visible });
  tableOn(fake(), "picks", { rows: all });
  tableOn(own.db, "groups", { rows: [MY_GROUP] });
  tableOn(own.db, "group_members", { rows: ALL_MEMBERSHIPS.filter((row) => row.group_id === GROUP) });
  tableOn(fake(), "groups", { rows: [MY_GROUP, SOMEONE_ELSES_GROUP] });
  tableOn(fake(), "group_members", { rows: ALL_MEMBERSHIPS });
}

const connect = (options: Parameters<typeof connectionRow>[2] = {}) => connections.rows.push(connectionRow(ME, NOW, options));

// A connection whose token has run out, and whose refresh Spotify refuses.
function connectRevoked() {
  connections.rows.push(connectionRow(ME, NOW, { left: 0 }));
  web.reply.token = () => answer(400, { error: "invalid_grant", error_description: "Refresh token revoked" });
}

const WITHOUT_SAVING = ALL_SCOPES.filter((scope) => scope !== "playlist-modify-private");

// A remembered playlist.
const remembered = (playlistId: string, { revealAt = PREV, groupId = null }: { revealAt?: string; groupId?: string | null } = {}): Row => ({
  user_id: ME,
  reveal_at: revealAt,
  group_id: groupId,
  playlist_id: playlistId,
  created_at: new Date(NOW - DAY).toISOString(),
  updated_at: new Date(NOW - DAY).toISOString(),
});

const urlOf = (id: string) => `https://open.spotify.com/playlist/${id}`;

// The songs each set or add request sent, as [method, playlist ID, URIs].
const songRequests = () =>
  web.apiCalls()
    .filter((request) => request.url.pathname.endsWith("/items"))
    .map((request) => [request.method, playlistIdOf(request), urisOf(request)]);

// Every song URI that went to Spotify.
const sentUris = () => web.apiCalls().flatMap((request) => urisOf(request) ?? []);

const timings = () => timingsOn(own.db, fake());

const sameTime = (a: unknown, b: string) => typeof a === "string" && Date.parse(a) === Date.parse(b);

// Every request carried the person's own token, and Radia's keys were never used.
function onlyTheirToken() {
  expect(web.apiCalls().length, "Spotify was asked").toBeGreaterThan(0);
  expect(web.apiCalls().map((request) => request.authorization)).toEqual(web.apiCalls().map(() => `Bearer ${tokenFor(ME)}`));
  expect(web.to("token")).toEqual([]);
}

function nothingStored() {
  expect(playlists.rows, "no remembered playlist").toEqual([]);
  expect(saves.rows, "no save logged").toEqual([]);
}

// ---------------------------------------------------------------------------
// getWeekSaveStatus
// ---------------------------------------------------------------------------

describe("getWeekSaveStatus: who sees the button", () => {
  it("is hidden when the switch is off, even for someone connected with picks to save", async () => {
    switchOff();
    connect();
    picks();
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({ kind: "hidden" });
    expect(await getWeekSaveStatus(ME, IN_GROUP)).toEqual({ kind: "hidden" });
    expect(web.sent).toEqual([]);
  });

  it("is hidden for someone not connected to Spotify", async () => {
    connections.rows.push(connectionRow(FRIEND, NOW));
    picks();
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({ kind: "hidden" });
    expect(await getWeekSaveStatus(ME, IN_GROUP)).toEqual({ kind: "hidden" });
    expect(web.apiCalls()).toEqual([]);
  });

  it("is hidden when the connection can't give a token any more", async () => {
    connectRevoked();
    picks();
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({ kind: "hidden" });
    expect(web.apiCalls()).toEqual([]);
  });

  it("is hidden on the Feed when nobody they can see picked for the latest reveal", async () => {
    connect();
    // Last week's pick and their own pick for the reveal still to come only.
    picks({ visible: [FRIEND_OLDER_PICK, MY_UPCOMING_PICK], all: [FRIEND_OLDER_PICK, MY_UPCOMING_PICK, STRANGER_PICK] });
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({ kind: "hidden" });
  });

  it("is hidden when none of the week's picks has a valid Spotify ID", async () => {
    connect();
    const broken = [pick(FRIEND, 1, "2026-12-14T00:00:00.000Z", PREV, { spotify_track_id: "not-a-spotify-id" })];
    picks({ visible: broken, all: broken });
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({ kind: "hidden" });
  });

  it("is hidden on a group's page for someone who isn't a member", async () => {
    connect();
    picks();
    expect(await getWeekSaveStatus(ME, NOT_MY_GROUP)).toEqual({ kind: "hidden" });
  });

  it("is hidden on a group's page when no member picked that week, even if a friend outside it did", async () => {
    connect();
    picks({ visible: [FRIEND_PICK, MY_UPCOMING_PICK], all: [FRIEND_PICK, MY_UPCOMING_PICK] });
    expect(await getWeekSaveStatus(ME, IN_GROUP)).toEqual({ kind: "hidden" });
  });

  it("asks someone whose connection lacks playlist-modify-private to reconnect, on the Feed and a group's page", async () => {
    connect({ scopes: WITHOUT_SAVING });
    picks();
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({ kind: "reconnect" });
    expect(await getWeekSaveStatus(ME, IN_GROUP)).toEqual({ kind: "reconnect" });
  });
});

describe("getWeekSaveStatus: ready", () => {
  it("is ready on the Feed with the latest reveal and nothing saved yet", async () => {
    connect();
    picks();
    const status = await getWeekSaveStatus(ME, FEED);
    expect(status).toEqual({ kind: "ready", revealAt: expect.any(String), saved: null });
    expect(sameTime((status as { revealAt?: unknown } | undefined)?.revealAt, PREV)).toBe(true);
  });

  it("is ready on a group's page for a member when a member picked", async () => {
    connect();
    picks();
    const status = await getWeekSaveStatus(ME, IN_GROUP);
    expect(status).toEqual({ kind: "ready", revealAt: expect.any(String), saved: null });
    expect(sameTime((status as { revealAt?: unknown } | undefined)?.revealAt, PREV)).toBe(true);
  });

  it("gives the remembered playlist's address once the Feed's week was saved, and not for the group's", async () => {
    connect();
    picks();
    playlists.rows.push(remembered("FeedPlaylist0000000001"));
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({ kind: "ready", revealAt: expect.any(String), saved: { url: urlOf("FeedPlaylist0000000001") } });
    expect(await getWeekSaveStatus(ME, IN_GROUP)).toEqual({ kind: "ready", revealAt: expect.any(String), saved: null });
  });

  it("gives the group's own remembered playlist on its page, and not on the Feed", async () => {
    connect();
    picks();
    playlists.rows.push(remembered("GroupPlaylist000000001", { groupId: GROUP }));
    expect(await getWeekSaveStatus(ME, IN_GROUP)).toEqual({ kind: "ready", revealAt: expect.any(String), saved: { url: urlOf("GroupPlaylist000000001") } });
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({ kind: "ready", revealAt: expect.any(String), saved: null });
  });

  it("doesn't count a playlist remembered for an earlier week, or someone else's for this week", async () => {
    connect();
    picks();
    playlists.rows.push(remembered("LastWeek00000000000001", { revealAt: OLDER }));
    playlists.rows.push({ ...remembered("Theirs0000000000000001"), user_id: FRIEND });
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({ kind: "ready", revealAt: expect.any(String), saved: null });
  });

  it("follows the dev reveal schedule (DEV_REVEAL_EVERY_MINUTES), as the Feed does", async () => {
    vi.stubEnv("DEV_REVEAL_EVERY_MINUTES", "10");
    // With a reveal every 10 minutes, the latest was at 06:00 UTC.
    const devReveal = "2026-12-22T06:00:00.000Z";
    const devPick = pick(FRIEND, 4, "2026-12-22T05:55:00.000Z", devReveal);
    connect();
    picks({ visible: [devPick, ...VISIBLE_PICKS], all: [devPick, ...ALL_PICKS] });
    const status = await getWeekSaveStatus(ME, FEED);
    expect(status).toEqual({ kind: "ready", revealAt: expect.any(String), saved: null });
    expect(sameTime((status as { revealAt?: unknown } | undefined)?.revealAt, devReveal)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// saveWeekFor
// ---------------------------------------------------------------------------

describe("saveWeekFor: when nothing is saved", () => {
  it("is hidden when the switch is off, without asking Spotify, storing or timing anything", async () => {
    switchOff();
    connect();
    picks();
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "hidden" });
    expect(web.sent).toEqual([]);
    nothingStored();
    expect(await timings()).toEqual([]);
  });

  it("is hidden for someone not connected", async () => {
    connections.rows.push(connectionRow(FRIEND, NOW));
    picks();
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "hidden" });
    expect(web.apiCalls()).toEqual([]);
    nothingStored();
    expect(await timings()).toEqual([]);
  });

  it("is hidden for a group the person isn't in, and nothing of that group goes to Spotify", async () => {
    connect();
    picks();
    expect(await saveWeekFor(ME, NOT_MY_GROUP, PREV)).toEqual({ kind: "hidden" });
    expect(web.apiCalls()).toEqual([]);
    nothingStored();
    expect(await timings()).toEqual([]);
  });

  it("asks someone without playlist-modify-private to reconnect, without asking Spotify or timing", async () => {
    connect({ scopes: WITHOUT_SAVING });
    picks();
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "reconnect" });
    expect(web.apiCalls()).toEqual([]);
    nothingStored();
    expect(await timings()).toEqual([]);
  });

  it("is stale when the week it was given is no longer the latest reveal (an earlier one, or one still to come)", async () => {
    connect();
    picks();
    expect(await saveWeekFor(ME, FEED, OLDER)).toEqual({ kind: "stale" });
    expect(await saveWeekFor(ME, IN_GROUP, OLDER)).toEqual({ kind: "stale" });
    expect(await saveWeekFor(ME, FEED, NEXT)).toEqual({ kind: "stale" });
    expect(web.apiCalls()).toEqual([]);
    nothingStored();
    expect(await timings()).toEqual([]);
  });

  it("is empty when none of the week's picks has a valid Spotify ID, without asking Spotify", async () => {
    connect();
    const broken = [
      pick(FRIEND, 1, "2026-12-14T00:00:00.000Z", PREV, { spotify_track_id: "short" }),
      pick(MATE, 2, "2026-12-15T00:00:00.000Z", PREV, { spotify_track_id: `${tid(2)}X` }),
    ];
    picks({ visible: broken, all: broken });
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "empty" });
    expect(web.apiCalls()).toEqual([]);
    nothingStored();
    expect(await timings()).toEqual([]);
  });

  it("is empty when nobody they can see picked that week", async () => {
    connect();
    picks({ visible: [FRIEND_OLDER_PICK, MY_UPCOMING_PICK], all: [FRIEND_OLDER_PICK, MY_UPCOMING_PICK, STRANGER_PICK] });
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "empty" });
    expect(web.apiCalls()).toEqual([]);
    nothingStored();
  });
});

describe("saveWeekFor: the first save of the Feed's week", () => {
  it("makes a private playlist named for the week, with their own token, and gives its address", async () => {
    connect();
    picks();
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]), created: true });
    const [made] = web.to("create");
    expect(web.to("create")).toHaveLength(1);
    expect(made?.body).toMatchObject({ name: "Radia · 20 Dec 2026", description: "Songs of the week from Radia", public: false });
    onlyTheirToken();
  });

  it("sets its songs to every pick they can see for the latest reveal, theirs included, in the Feed's order, each song once", async () => {
    connect();
    picks();
    await saveWeekFor(ME, FEED, PREV);
    expect(songRequests()).toEqual([["PUT", NEW_PLAYLIST_IDS[0], [uri(2), uri(1), uri(3)]]]);
  });

  it("never sends a stranger's pick, a pick for the reveal still to come, or last week's", async () => {
    connect();
    picks();
    await saveWeekFor(ME, FEED, PREV);
    expect(sentUris().length, "songs were sent").toBeGreaterThan(0);
    expect(sentUris()).not.toContain(uri(9));
    expect(sentUris()).not.toContain(uri(8));
    expect(sentUris()).not.toContain(uri(7));
  });

  it("sends Spotify nothing about who picked what: no captions and no Radia IDs", async () => {
    connect();
    picks();
    await saveWeekFor(ME, FEED, PREV);
    expect(web.apiCalls().length, "Spotify was asked").toBeGreaterThan(0);
    const everything = web.sent.map((request) => `${request.url.href} ${request.raw}`).join("\n");
    expect(everything).not.toContain(SECRET_CAPTION);
    for (const person of [ME, FRIEND, MATE, FRIEND_TOO]) expect(everything).not.toContain(person);
    // The new playlist carries its name, description and privacy, nothing else.
    const fields = Object.keys((web.to("create")[0]?.body as Record<string, unknown> | undefined) ?? {});
    expect(fields).toEqual(expect.arrayContaining(["name", "description", "public"]));
    expect(fields.filter((field) => !["name", "description", "public", "collaborative"].includes(field))).toEqual([]);
  });

  it("remembers the playlist for the person, the week and the Feed", async () => {
    connect();
    picks();
    await saveWeekFor(ME, FEED, PREV);
    expect(playlists.rows).toHaveLength(1);
    expect(playlists.rows[0]).toMatchObject({ user_id: ME, playlist_id: NEW_PLAYLIST_IDS[0] });
    expect(playlists.rows[0]?.group_id ?? null).toBeNull();
    expect(sameTime(playlists.rows[0]?.reveal_at, PREV)).toBe(true);
  });

  it("logs one save: who, which week, the Feed, and that it made a playlist", async () => {
    connect();
    picks();
    await saveWeekFor(ME, FEED, PREV);
    expect(saves.rows).toHaveLength(1);
    expect(saves.rows[0]).toMatchObject({ user_id: ME, target: "feed", created: true });
    expect(saves.rows[0]?.group_id ?? null).toBeNull();
    expect(sameTime(saves.rows[0]?.reveal_at, PREV)).toBe(true);
  });

  it("records one spotify-save-week-server timing as user, after the answer", async () => {
    connect();
    picks();
    await saveWeekFor(ME, FEED, PREV);
    expect(await timings()).toEqual([{ kind: "spotify-save-week-server", ok: true, detail: "user" }]);
  });

  it("puts more than 100 songs in 100s: PUT the first 100, then POST the rest, in order, to the same playlist", async () => {
    connect();
    const many = Array.from({ length: 230 }, (_, index) =>
      pick(`${String(index).padStart(8, "0")}-0000-4000-8000-000000000000`, index + 100, new Date(Date.parse("2026-12-14T00:00:00.000Z") + index * 60_000).toISOString()),
    );
    // Given out of order: the Feed's order is when each person first picked.
    const shuffled = [...many.slice(115), ...many.slice(0, 115)];
    picks({ visible: shuffled, all: shuffled });
    await saveWeekFor(ME, FEED, PREV);
    const expected = many.map((row) => `spotify:track:${row.spotify_track_id}`);
    expect(songRequests()).toEqual([
      ["PUT", NEW_PLAYLIST_IDS[0], expected.slice(0, 100)],
      ["POST", NEW_PLAYLIST_IDS[0], expected.slice(100, 200)],
      ["POST", NEW_PLAYLIST_IDS[0], expected.slice(200)],
    ]);
  });

  it("leaves out picks without a valid Spotify ID and saves the rest", async () => {
    connect();
    const mixed = [FRIEND_PICK, pick(MATE, 5, "2026-12-14T10:00:00.000Z", PREV, { spotify_track_id: "local-file" }), MY_PICK];
    picks({ visible: mixed, all: mixed });
    expect(await saveWeekFor(ME, FEED, PREV)).toMatchObject({ kind: "ok" });
    expect(songRequests()).toEqual([["PUT", NEW_PLAYLIST_IDS[0], [uri(2), uri(1)]]]);
  });

  it("follows the dev reveal schedule (DEV_REVEAL_EVERY_MINUTES), naming the playlist for that reveal's date", async () => {
    vi.stubEnv("DEV_REVEAL_EVERY_MINUTES", "10");
    const devReveal = "2026-12-22T06:00:00.000Z";
    const devPick = pick(FRIEND, 4, "2026-12-22T05:55:00.000Z", devReveal);
    connect();
    picks({ visible: [devPick, ...VISIBLE_PICKS], all: [devPick, ...ALL_PICKS] });
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "stale" });
    expect(await saveWeekFor(ME, FEED, devReveal)).toMatchObject({ kind: "ok", created: true });
    expect(web.to("create")[0]?.body).toMatchObject({ name: "Radia · 22 Dec 2026" });
    expect(songRequests()).toEqual([["PUT", NEW_PLAYLIST_IDS[0], [uri(4)]]]);
  });
});

describe("saveWeekFor: a group's week", () => {
  it("makes a private playlist named for the group and the week", async () => {
    connect();
    picks();
    expect(await saveWeekFor(ME, IN_GROUP, PREV)).toEqual({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]), created: true });
    expect(web.to("create")[0]?.body).toMatchObject({
      name: "Sunday Club · Radia · 20 Dec 2026",
      description: "Songs of the week from Radia",
      public: false,
    });
    onlyTheirToken();
  });

  it("sets its songs to the members' picks only, theirs included, in the Feed's order", async () => {
    connect();
    picks();
    await saveWeekFor(ME, IN_GROUP, PREV);
    // ME (15th), MATE (16th) and FRIEND_TOO (17th); FRIEND isn't a member.
    expect(songRequests()).toEqual([["PUT", NEW_PLAYLIST_IDS[0], [uri(1), uri(3), uri(2)]]]);
    expect(sentUris()).not.toContain(uri(9));
  });

  it("remembers it for the group, and logs a group save", async () => {
    connect();
    picks();
    await saveWeekFor(ME, IN_GROUP, PREV);
    expect(playlists.rows).toHaveLength(1);
    expect(playlists.rows[0]).toMatchObject({ user_id: ME, group_id: GROUP, playlist_id: NEW_PLAYLIST_IDS[0] });
    expect(sameTime(playlists.rows[0]?.reveal_at, PREV)).toBe(true);
    expect(saves.rows).toHaveLength(1);
    expect(saves.rows[0]).toMatchObject({ user_id: ME, group_id: GROUP, target: "group", created: true });
    expect(sameTime(saves.rows[0]?.reveal_at, PREV)).toBe(true);
  });

  it("keeps the Feed's and the group's playlists apart: each target gets its own", async () => {
    connect();
    picks();
    await saveWeekFor(ME, FEED, PREV);
    await saveWeekFor(ME, IN_GROUP, PREV);
    expect(web.to("create")).toHaveLength(2);
    const stored = playlists.rows.map((row) => [row.group_id ?? null, row.playlist_id]);
    expect(stored).toEqual(expect.arrayContaining([[null, NEW_PLAYLIST_IDS[0]], [GROUP, NEW_PLAYLIST_IDS[1]]]));
    expect(stored).toHaveLength(2);
  });
});

describe("saveWeekFor: saving the same week again", () => {
  const EXISTING = "Existing00000000000001";

  it("reuses the remembered playlist: replaces its songs with the week's picks now, without making another", async () => {
    connect();
    picks();
    playlists.rows.push(remembered(EXISTING));
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "ok", url: urlOf(EXISTING), created: false });
    expect(web.to("create")).toEqual([]);
    expect(songRequests()).toEqual([["PUT", EXISTING, [uri(2), uri(1), uri(3)]]]);
    expect(playlists.rows.map((row) => row.playlist_id)).toEqual([EXISTING]);
  });

  it("logs the second save as an update", async () => {
    connect();
    picks();
    await saveWeekFor(ME, FEED, PREV);
    await saveWeekFor(ME, FEED, PREV);
    expect(web.to("create")).toHaveLength(1);
    expect(saves.rows.map((row) => row.created)).toEqual([true, false]);
    expect(saves.rows.every((row) => row.user_id === ME && row.target === "feed")).toBe(true);
  });

  it("makes a new playlist, and remembers it instead, when the old one is no longer in their library", async () => {
    connect();
    picks();
    playlists.rows.push(remembered(EXISTING));
    web.reply.contains = (request) =>
      answer(200, [request.url.searchParams.get("uris") === `spotify:playlist:${EXISTING}` ? false : true]);
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]), created: true });
    expect(web.to("create")).toHaveLength(1);
    expect(songRequests().at(-1)).toEqual(["PUT", NEW_PLAYLIST_IDS[0], [uri(2), uri(1), uri(3)]]);
    expect(playlists.rows.map((row) => row.playlist_id)).toEqual([NEW_PLAYLIST_IDS[0]]);
    expect(saves.rows.map((row) => row.created)).toEqual([true]);
  });

  it("makes a new playlist, and remembers it instead, when Spotify says the old one is gone (404)", async () => {
    connect();
    picks();
    playlists.rows.push(remembered(EXISTING));
    web.reply.replace = (request) => (playlistIdOf(request) === EXISTING ? NOT_FOUND : answer(200, { snapshot_id: "s" }));
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]), created: true });
    expect(web.to("create")).toHaveLength(1);
    expect(songRequests().at(-1)).toEqual(["PUT", NEW_PLAYLIST_IDS[0], [uri(2), uri(1), uri(3)]]);
    expect(playlists.rows.map((row) => row.playlist_id)).toEqual([NEW_PLAYLIST_IDS[0]]);
  });

  it("doesn't reuse a playlist remembered for an earlier week", async () => {
    connect();
    picks();
    playlists.rows.push(remembered("LastWeek00000000000001", { revealAt: OLDER }));
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]), created: true });
    expect(songRequests()).toEqual([["PUT", NEW_PLAYLIST_IDS[0], [uri(2), uri(1), uri(3)]]]);
    expect(playlists.rows).toHaveLength(2);
  });
});

// Spotify's failures, what saveWeekFor may answer for each, and the timing's
// reason. A 401 (Spotify refusing the person's token) is the connection
// ending or a failure: the spec gives the reason (expired) but not which.
const FAILURES: [string, WebReply, string[], string][] = [
  ["429 QUOTA_EXCEEDED", QUOTA, ["failed"], "quota"],
  ["429", RATE_LIMITED, ["failed"], "rate-limited"],
  ["500", SERVER_ERROR, ["failed"], "error"],
  ["503", answer(503, "unavailable"), ["failed"], "error"],
  ["a network error", "network", ["failed"], "error"],
  ["401", UNAUTHORISED, ["expired", "failed"], "expired"],
];

// The outcome's kind, checked to be one of those allowed and nothing more.
function expectOutcome(outcome: unknown, kinds: string[]) {
  expect(outcome).toEqual({ kind: expect.any(String) });
  expect(kinds).toContain((outcome as { kind?: string } | undefined)?.kind);
}

describe("saveWeekFor: when Spotify fails", () => {
  it.each(FAILURES)("after %s making the playlist, gives failed (a 401: expired or failed), remembers and logs nothing, and records the reason", async (_label, failure, kinds, reason) => {
    connect();
    picks();
    web.reply.create = () => failure;
    expectOutcome(await saveWeekFor(ME, FEED, PREV), kinds);
    nothingStored();
    expect(await timings()).toEqual([{ kind: "spotify-save-week-server", ok: false, detail: reason }]);
  });

  it.each(FAILURES)("after %s setting the songs, gives failed (a 401: expired or failed), logs no save, and records the reason", async (_label, failure, kinds, reason) => {
    connect();
    picks();
    web.reply.replace = () => failure;
    expectOutcome(await saveWeekFor(ME, FEED, PREV), kinds);
    expect(saves.rows, "no save logged").toEqual([]);
    expect(await timings()).toEqual([{ kind: "spotify-save-week-server", ok: false, detail: reason }]);
  });

  it("remembers a playlist once it was made, even when setting its songs then failed, and the next try reuses it", async () => {
    connect();
    picks();
    web.reply.replace = () => SERVER_ERROR;
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "failed" });
    expect(playlists.rows.map((row) => row.playlist_id)).toEqual([NEW_PLAYLIST_IDS[0]]);

    web.reply.replace = () => answer(200, { snapshot_id: "s" });
    expect(await saveWeekFor(ME, FEED, PREV)).toMatchObject({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]) });
    expect(web.to("create")).toHaveLength(1);
    expect(songRequests().at(-1)).toEqual(["PUT", NEW_PLAYLIST_IDS[0], [uri(2), uri(1), uri(3)]]);
    expect(playlists.rows.map((row) => row.playlist_id)).toEqual([NEW_PLAYLIST_IDS[0]]);
  });

  it("gives failed when checking the library fails, without making another playlist", async () => {
    connect();
    picks();
    playlists.rows.push(remembered("Existing00000000000001"));
    web.reply.contains = () => SERVER_ERROR;
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "failed" });
    expect(web.to("create")).toEqual([]);
    expect(playlists.rows.map((row) => row.playlist_id)).toEqual(["Existing00000000000001"]);
  });

  it("gives expired when the connection can't give a token any more, without asking Spotify's Web API", async () => {
    connectRevoked();
    picks();
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "expired" });
    expect(web.apiCalls()).toEqual([]);
    nothingStored();
  });

  it("never asks Radia's keys or makes a playlist with them when the person's token fails", async () => {
    connect();
    picks();
    web.reply.create = () => UNAUTHORISED;
    await saveWeekFor(ME, FEED, PREV);
    expect(web.to("create").length).toBeGreaterThan(0);
    expect(web.to("token")).toEqual([]);
    expect(web.apiCalls().every((request) => request.authorization === `Bearer ${tokenFor(ME)}`)).toBe(true);
  });
});

describe("saveWeekFor: tokens stay out of the logs", () => {
  it("never writes the person's token to the console, even when Spotify fails", async () => {
    const lines: string[] = [];
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg) ?? String(arg))).join(" "));
      });
    }
    connect();
    picks();
    web.reply.create = () => SERVER_ERROR;
    expect(await saveWeekFor(ME, FEED, PREV)).toEqual({ kind: "failed" });
    expect(lines.join("\n")).not.toContain(tokenFor(ME));
  });
});
