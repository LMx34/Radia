// "Create in Spotify" on the server (src/features/spotify/save-week-server.ts):
// - getWeekSaveStatus(userId, target): what the Feed's or a group page's
//   button and sheet get: hidden (switched off, not connected, a connection
//   that can't give a token, nothing to save, not a member), reconnect (no
//   playlist-modify-private), or ready with the week's reveal, the default
//   name, the week's songs (in the Feed's order, each once, with whether the
//   person liked any pick of it) and whether a cover can be uploaded
//   (ugc-image-upload);
// - saveWeekFor(userId, target, request): checks the name and cover, reads
//   the picks with the person's own login (so row-level security decides what
//   can go to Spotify), makes a NEW playlist every time with the chosen name
//   and privacy, puts in the ticked songs the person can see (in the Feed's
//   order, each once), uploads the cover after the songs when the connection
//   allows it, logs each successful creation and records one timing
//   (spotify-save-week-server) after each save that asks Spotify. The
//   playlists remembered before (spotify_week_playlists) are no longer read
//   or written.
//
// The person's own login (createClient) is a second fake Supabase, holding
// only what row-level security would let them read; the secret key's client
// (createAdminClient) is the usual fake, holding everything. So a pick that
// reaches Spotify through the secret key shows up as one they couldn't see.
// Likes are held both as a likes table and embedded in each pick (as an
// embedded select would give them). Spotify is a stand-in (save-week-kit.ts);
// the connection (session.ts) and startServerTiming are the real ones.
import { Buffer } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WeekSong } from "@/features/spotify/save-week";
import { getWeekSaveStatus, saveWeekFor, type WeekSaveRequest, type WeekTarget } from "@/features/spotify/save-week-server";
import { createFakeSupabase, fake } from "../support/fake-supabase";
import { testUser } from "../support/user";
import { connectionsTable, switchOff, switchOn, type ConnectionsTable, type Row } from "./kit";
import { ALL_SCOPES, DAY, connectionRow, tokenFor } from "./listening-kit";
import {
  NEW_PLAYLIST_IDS,
  QUOTA,
  RATE_LIMITED,
  SERVER_ERROR,
  UNAUTHORISED,
  answer,
  fakeSpotifyWeb,
  imagePlaylistIdOf,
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
const BAD_GROUP: WeekTarget = { kind: "group", groupId: "not-a-uuid" };

// A valid Spotify track ID (22 letters and digits), and its URI.
const tid = (n: number) => `Trk${String(n).padStart(19, "0")}`;
const uri = (n: number) => `spotify:track:${tid(n)}`;
const art = (n: number) => `https://i.scdn.co/image/art${n}`;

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
  album_name: `Album ${n}`,
  album_art_url: art(n),
  ...changes,
});

// The week's picks. The Feed's order is when each person first picked.
const FRIEND_PICK = pick(FRIEND, 2, "2026-12-14T09:00:00.000Z"); // first, the Feed's song 2
const MY_PICK = pick(ME, 1, "2026-12-15T01:00:00.000Z");
const MATE_PICK = pick(MATE, 3, "2026-12-16T00:00:00.000Z");
const FRIEND_TOO_PICK = pick(FRIEND_TOO, 2, "2026-12-17T00:00:00.000Z"); // the same song as FRIEND's
// Picks that must never be listed or go to Spotify for this week.
const STRANGER_PICK = pick(STRANGER, 9, "2026-12-14T00:00:00.000Z"); // not connected to ME
const MY_UPCOMING_PICK = pick(ME, 8, "2026-12-21T00:00:00.000Z", NEXT); // for the reveal still to come
const FRIEND_OLDER_PICK = pick(FRIEND, 7, "2026-12-07T00:00:00.000Z", OLDER); // last week's
const FRIEND_OLDER_SAME_SONG = pick(FRIEND, 1, "2026-12-08T00:00:00.000Z", OLDER); // last week's, ME's song this week

// Likes, as row-level security shows them to ME: ME liked FRIEND_TOO's pick of
// song 2 (the later pick of it), last week's pick of song 1 and their own
// upcoming pick; FRIEND liked MATE's song 3.
const like = (row: Row, userId: string): Row => ({ pick_id: row.id, user_id: userId, created_at: "2026-12-21T00:00:00.000Z" });
const VISIBLE_LIKES = [
  like(FRIEND_TOO_PICK, ME),
  like(FRIEND_OLDER_SAME_SONG, ME),
  like(MY_UPCOMING_PICK, ME),
  like(MATE_PICK, FRIEND),
];
const ALL_LIKES = [...VISIBLE_LIKES, like(STRANGER_PICK, STRANGER)];

// Everything in the database, and what ME's own login can read of it.
const ALL_PICKS = [MATE_PICK, STRANGER_PICK, FRIEND_TOO_PICK, MY_UPCOMING_PICK, MY_PICK, FRIEND_OLDER_PICK, FRIEND_OLDER_SAME_SONG, FRIEND_PICK];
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

// A connection with every permission, the cover's included.
const WITH_COVER = [...ALL_SCOPES, "ugc-image-upload"];
const WITHOUT_SAVING = WITH_COVER.filter((scope) => scope !== "playlist-modify-private");

// A JPEG's bytes as base64.
const jpeg = (bytes: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(bytes - 4, 0x41)]).toString("base64");
const COVER = jpeg(3000);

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

// Each pick with the likes on it embedded.
const withLikes = (rows: Row[], likes: Row[]) => rows.map((row) => ({ ...row, likes: likes.filter((entry) => entry.pick_id === row.id) }));

// The picks, likes and groups: everything on the secret key's client, and
// only what row-level security shows ME on their own login.
function picks({
  visible = VISIBLE_PICKS,
  all = ALL_PICKS,
  likes = VISIBLE_LIKES,
  allLikes = ALL_LIKES,
}: { visible?: Row[]; all?: Row[]; likes?: Row[]; allLikes?: Row[] } = {}) {
  tableOn(own.db, "picks", { rows: withLikes(visible, likes) });
  tableOn(fake(), "picks", { rows: withLikes(all, allLikes) });
  tableOn(own.db, "likes", { rows: likes });
  tableOn(fake(), "likes", { rows: allLikes });
  tableOn(own.db, "groups", { rows: [MY_GROUP] });
  tableOn(own.db, "group_members", { rows: ALL_MEMBERSHIPS.filter((row) => row.group_id === GROUP) });
  tableOn(fake(), "groups", { rows: [MY_GROUP, SOMEONE_ELSES_GROUP] });
  tableOn(fake(), "group_members", { rows: ALL_MEMBERSHIPS });
}

const connect = (options: Parameters<typeof connectionRow>[2] = {}) => connections.rows.push(connectionRow(ME, NOW, options));
const connectWithCover = () => connect({ scopes: WITH_COVER });

// A connection whose token has run out, and whose refresh Spotify refuses.
function connectRevoked() {
  connections.rows.push(connectionRow(ME, NOW, { left: 0, scopes: WITH_COVER }));
  web.reply.token = () => answer(400, { error: "invalid_grant", error_description: "Refresh token revoked" });
}

// A playlist remembered by the old "one per week" saving.
const remembered = (playlistId: string, { revealAt = PREV, groupId = null }: { revealAt?: string; groupId?: string | null } = {}): Row => ({
  user_id: ME,
  reveal_at: revealAt,
  group_id: groupId,
  playlist_id: playlistId,
  created_at: new Date(NOW - DAY).toISOString(),
  updated_at: new Date(NOW - DAY).toISOString(),
});

// The sheet's request: every song of the Feed's week ticked, private, no cover.
const request = (changes: Partial<WeekSaveRequest> = {}): WeekSaveRequest => ({
  revealAt: PREV,
  name: "Our week",
  isPublic: false,
  trackIds: [tid(2), tid(1), tid(3)],
  cover: null,
  ...changes,
});

const song = (n: number, liked = false): WeekSong => ({ trackId: tid(n), title: `Song ${n}`, artist: `Artist ${n}`, artworkUrl: art(n), liked });

const urlOf = (id: string) => `https://open.spotify.com/playlist/${id}`;

// The songs each set or add request sent, as [method, playlist ID, URIs].
const songRequests = () =>
  web.apiCalls()
    .filter((sent) => sent.url.pathname.endsWith("/items"))
    .map((sent) => [sent.method, playlistIdOf(sent), urisOf(sent)]);

// Every song URI that went to Spotify.
const sentUris = () => web.apiCalls().flatMap((sent) => urisOf(sent) ?? []);

const timings = () => timingsOn(own.db, fake());

const sameTime = (a: unknown, b: string) => typeof a === "string" && Date.parse(a) === Date.parse(b);

// Every request carried the person's own token, and Radia's keys were never used.
function onlyTheirToken() {
  expect(web.apiCalls().length, "Spotify was asked").toBeGreaterThan(0);
  expect(web.apiCalls().map((sent) => sent.authorization)).toEqual(web.apiCalls().map(() => `Bearer ${tokenFor(ME)}`));
  expect(web.to("token")).toEqual([]);
}

function nothingMade() {
  expect(web.to("create"), "no playlist made").toEqual([]);
  expect(web.to("image"), "no cover uploaded").toEqual([]);
  expect(saves.rows, "no save logged").toEqual([]);
}

// The old remembered playlists are neither read nor written.
function rememberedUntouched() {
  expect(fake().callsFor("table:spotify_week_playlists")).toEqual([]);
  expect(own.db.callsFor("table:spotify_week_playlists")).toEqual([]);
}

const revealOf = (status: unknown) => (status as { revealAt?: unknown } | undefined)?.revealAt;

// ---------------------------------------------------------------------------
// getWeekSaveStatus
// ---------------------------------------------------------------------------

describe("getWeekSaveStatus: who sees the button", () => {
  it("is hidden when the switch is off, even for someone connected with picks to save", async () => {
    switchOff();
    connectWithCover();
    picks();
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({ kind: "hidden" });
    expect(await getWeekSaveStatus(ME, IN_GROUP)).toEqual({ kind: "hidden" });
    expect(web.sent).toEqual([]);
  });

  it("is hidden for someone not connected to Spotify", async () => {
    connections.rows.push(connectionRow(FRIEND, NOW, { scopes: WITH_COVER }));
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
    connectWithCover();
    picks({ visible: [FRIEND_OLDER_PICK, MY_UPCOMING_PICK], all: [FRIEND_OLDER_PICK, MY_UPCOMING_PICK, STRANGER_PICK] });
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({ kind: "hidden" });
  });

  it("is hidden when none of the week's picks has a valid Spotify ID", async () => {
    connectWithCover();
    const broken = [pick(FRIEND, 1, "2026-12-14T00:00:00.000Z", PREV, { spotify_track_id: "not-a-spotify-id" })];
    picks({ visible: broken, all: broken });
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({ kind: "hidden" });
  });

  it("is hidden on a group's page for someone who isn't a member, or for a group ID that isn't one", async () => {
    connectWithCover();
    picks();
    expect(await getWeekSaveStatus(ME, NOT_MY_GROUP)).toEqual({ kind: "hidden" });
    expect(await getWeekSaveStatus(ME, BAD_GROUP)).toEqual({ kind: "hidden" });
  });

  it("is hidden on a group's page when no member picked that week, even if a friend outside it did", async () => {
    connectWithCover();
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
  it("is ready on the Feed with the latest reveal, the default name, the week's songs and the cover allowed", async () => {
    connectWithCover();
    picks();
    const status = await getWeekSaveStatus(ME, FEED);
    expect(status).toEqual({
      kind: "ready",
      revealAt: expect.any(String),
      defaultName: "Radia · 20 Dec 2026",
      songs: [song(2, true), song(1), song(3)],
      canUploadCover: true,
    });
    expect(sameTime(revealOf(status), PREV)).toBe(true);
  });

  it("lists every song they can see for the latest reveal, theirs included, in the Feed's order, a song picked twice once", async () => {
    connectWithCover();
    picks();
    const status = await getWeekSaveStatus(ME, FEED);
    expect(status).toMatchObject({ kind: "ready" });
    const songs = (status as { songs?: WeekSong[] }).songs ?? [];
    expect(songs.map((entry) => entry.trackId)).toEqual([tid(2), tid(1), tid(3)]);
  });

  it("never lists a stranger's pick, a pick for the reveal still to come, or last week's", async () => {
    connectWithCover();
    picks();
    const status = await getWeekSaveStatus(ME, FEED);
    expect(status).toMatchObject({ kind: "ready" });
    const ids = ((status as { songs?: WeekSong[] }).songs ?? []).map((entry) => entry.trackId);
    expect(ids.length, "songs were listed").toBeGreaterThan(0);
    expect(ids).not.toContain(tid(9));
    expect(ids).not.toContain(tid(8));
    expect(ids).not.toContain(tid(7));
  });

  it("marks a song liked only when they liked a pick of it this week: not a like from someone else, or on last week's pick of it", async () => {
    connectWithCover();
    picks();
    const status = await getWeekSaveStatus(ME, FEED);
    const liked = ((status as { songs?: WeekSong[] } | undefined)?.songs ?? []).map((entry) => [entry.trackId, entry.liked]);
    // Song 2: ME liked FRIEND_TOO's (later) pick of it. Song 1: only last
    // week's pick of it was liked. Song 3: FRIEND liked it, not ME.
    expect(liked).toEqual([
      [tid(2), true],
      [tid(1), false],
      [tid(3), false],
    ]);
  });

  it("marks no song liked when they liked nothing", async () => {
    connectWithCover();
    picks({ likes: [like(MATE_PICK, FRIEND)], allLikes: [like(MATE_PICK, FRIEND)] });
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({
      kind: "ready",
      revealAt: expect.any(String),
      defaultName: "Radia · 20 Dec 2026",
      songs: [song(2), song(1), song(3)],
      canUploadCover: true,
    });
  });

  it("is ready on a group's page for a member, with the group's default name and only the members' songs", async () => {
    connectWithCover();
    picks();
    const status = await getWeekSaveStatus(ME, IN_GROUP);
    // ME (15th), MATE (16th) and FRIEND_TOO (17th); FRIEND isn't a member.
    expect(status).toEqual({
      kind: "ready",
      revealAt: expect.any(String),
      defaultName: "Sunday Club · Radia · 20 Dec 2026",
      songs: [song(1), song(3), song(2, true)],
      canUploadCover: true,
    });
    expect(sameTime(revealOf(status), PREV)).toBe(true);
  });

  it("doesn't allow a cover for a connection without ugc-image-upload, but is still ready", async () => {
    connect({ scopes: ALL_SCOPES });
    picks();
    expect(await getWeekSaveStatus(ME, FEED)).toEqual({
      kind: "ready",
      revealAt: expect.any(String),
      defaultName: "Radia · 20 Dec 2026",
      songs: [song(2, true), song(1), song(3)],
      canUploadCover: false,
    });
  });

  it("leaves songs without a valid Spotify ID out of the list", async () => {
    connectWithCover();
    const mixed = [FRIEND_PICK, pick(MATE, 5, "2026-12-14T10:00:00.000Z", PREV, { spotify_track_id: "local-file" }), MY_PICK];
    picks({ visible: mixed, all: mixed, likes: [], allLikes: [] });
    const status = await getWeekSaveStatus(ME, FEED);
    expect(status).toMatchObject({ kind: "ready", songs: [song(2), song(1)] });
  });

  it("no longer reads the remembered playlists, even when one exists for the week", async () => {
    connectWithCover();
    picks();
    playlists.rows.push(remembered("FeedPlaylist0000000001"));
    const status = await getWeekSaveStatus(ME, FEED);
    expect(status).toMatchObject({ kind: "ready", defaultName: "Radia · 20 Dec 2026" });
    expect(status).not.toHaveProperty("saved");
    rememberedUntouched();
  });

  it("follows the dev reveal schedule (DEV_REVEAL_EVERY_MINUTES), as the Feed does", async () => {
    vi.stubEnv("DEV_REVEAL_EVERY_MINUTES", "10");
    // With a reveal every 10 minutes, the latest was at 06:00 UTC.
    const devReveal = "2026-12-22T06:00:00.000Z";
    const devPick = pick(FRIEND, 4, "2026-12-22T05:55:00.000Z", devReveal);
    connectWithCover();
    picks({ visible: [devPick, ...VISIBLE_PICKS], all: [devPick, ...ALL_PICKS] });
    const status = await getWeekSaveStatus(ME, FEED);
    expect(status).toEqual({
      kind: "ready",
      revealAt: expect.any(String),
      defaultName: "Radia · 22 Dec 2026",
      songs: [song(4)],
      canUploadCover: true,
    });
    expect(sameTime(revealOf(status), devReveal)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// saveWeekFor: when nothing is made
// ---------------------------------------------------------------------------

describe("saveWeekFor: when nothing is made", () => {
  it("is hidden when the switch is off, without asking Spotify, storing or timing anything", async () => {
    switchOff();
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request())).toEqual({ kind: "hidden" });
    expect(web.sent).toEqual([]);
    nothingMade();
    expect(await timings()).toEqual([]);
  });

  it("is hidden for someone not connected", async () => {
    connections.rows.push(connectionRow(FRIEND, NOW, { scopes: WITH_COVER }));
    picks();
    expect(await saveWeekFor(ME, FEED, request())).toEqual({ kind: "hidden" });
    expect(web.apiCalls()).toEqual([]);
    nothingMade();
    expect(await timings()).toEqual([]);
  });

  it("is hidden for a group the person isn't in, or a group ID that isn't one, and nothing goes to Spotify", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, NOT_MY_GROUP, request({ trackIds: [tid(3), tid(9)] }))).toEqual({ kind: "hidden" });
    expect(await saveWeekFor(ME, BAD_GROUP, request())).toEqual({ kind: "hidden" });
    expect(web.apiCalls()).toEqual([]);
    nothingMade();
    expect(await timings()).toEqual([]);
  });

  it("asks someone without playlist-modify-private to reconnect, without asking Spotify or timing", async () => {
    connect({ scopes: WITHOUT_SAVING });
    picks();
    expect(await saveWeekFor(ME, FEED, request())).toEqual({ kind: "reconnect" });
    expect(web.apiCalls()).toEqual([]);
    nothingMade();
    expect(await timings()).toEqual([]);
  });

  it("is stale when the week it was given is no longer the latest reveal (an earlier one, or one still to come)", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request({ revealAt: OLDER }))).toEqual({ kind: "stale" });
    expect(await saveWeekFor(ME, IN_GROUP, request({ revealAt: OLDER }))).toEqual({ kind: "stale" });
    expect(await saveWeekFor(ME, FEED, request({ revealAt: NEXT }))).toEqual({ kind: "stale" });
    expect(web.apiCalls()).toEqual([]);
    nothingMade();
    expect(await timings()).toEqual([]);
  });

  it("is empty when no song is ticked, without asking Spotify", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request({ trackIds: [] }))).toEqual({ kind: "empty" });
    expect(web.apiCalls()).toEqual([]);
    nothingMade();
  });

  it("is empty when every ticked song is one they can't see this week (a stranger's, an upcoming one, last week's, not an ID)", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request({ trackIds: [tid(9), tid(8), tid(7), "not-a-spotify-id"] }))).toEqual({ kind: "empty" });
    expect(web.apiCalls()).toEqual([]);
    nothingMade();
  });

  it("is empty when none of the week's picks has a valid Spotify ID, even if one is sent", async () => {
    connectWithCover();
    const broken = [
      pick(FRIEND, 1, "2026-12-14T00:00:00.000Z", PREV, { spotify_track_id: "short" }),
      pick(MATE, 2, "2026-12-15T00:00:00.000Z", PREV, { spotify_track_id: `${tid(2)}X` }),
    ];
    picks({ visible: broken, all: broken });
    expect(await saveWeekFor(ME, FEED, request({ trackIds: ["short", `${tid(2)}X`] }))).toEqual({ kind: "empty" });
    expect(web.apiCalls()).toEqual([]);
    nothingMade();
  });

  it("is empty for a group when the ticked songs were picked only by people outside it", async () => {
    connectWithCover();
    const outside = pick(FRIEND, 6, "2026-12-14T11:00:00.000Z");
    picks({ visible: [outside, ...VISIBLE_PICKS], all: [outside, ...ALL_PICKS] });
    expect(await saveWeekFor(ME, IN_GROUP, request({ trackIds: [tid(6)] }))).toEqual({ kind: "empty" });
    expect(web.apiCalls()).toEqual([]);
    nothingMade();
  });

  it("refuses an empty name, or one that's only spaces, as bad-name, before anything is made", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request({ name: "" }))).toEqual({ kind: "bad-name" });
    expect(await saveWeekFor(ME, FEED, request({ name: "   " }))).toEqual({ kind: "bad-name" });
    expect(web.apiCalls()).toEqual([]);
    nothingMade();
  });

  it("refuses a name over 100 characters after trimming as bad-name, before anything is made", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request({ name: "n".repeat(101) }))).toEqual({ kind: "bad-name" });
    expect(web.apiCalls()).toEqual([]);
    nothingMade();
  });

  it.each([
    ["text that isn't base64", "this is not base64!!"],
    ["a PNG", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64")],
    ["a JPEG over 256 KB as base64", jpeg(((256 * 1024) / 4) * 3 + 3)],
  ])("refuses %s as a cover (bad-cover), before anything is made", async (_label, cover) => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request({ cover }))).toEqual({ kind: "bad-cover" });
    expect(web.apiCalls()).toEqual([]);
    nothingMade();
  });
});

// ---------------------------------------------------------------------------
// saveWeekFor: making the playlist
// ---------------------------------------------------------------------------

describe("saveWeekFor: making the Feed's playlist", () => {
  it("makes a new private playlist with the chosen name and the description, with their own token, and gives its address", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request())).toEqual({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]), coverFailed: false });
    expect(web.to("create")).toHaveLength(1);
    expect(web.to("create")[0]?.body).toMatchObject({ name: "Our week", description: "Songs of the week from Radia", public: false });
    onlyTheirToken();
  });

  it("makes a public playlist when asked for public", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request({ isPublic: true }))).toEqual({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]), coverFailed: false });
    expect(web.to("create")[0]?.body).toMatchObject({ name: "Our week", public: true });
  });

  it("trims the name, and accepts one of exactly 100 characters", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request({ name: "  Road trip  " }))).toMatchObject({ kind: "ok" });
    const hundred = "h".repeat(100);
    expect(await saveWeekFor(ME, FEED, request({ name: ` ${hundred} ` }))).toMatchObject({ kind: "ok" });
    expect(web.to("create").map((sent) => (sent.body as { name?: unknown } | null)?.name)).toEqual(["Road trip", hundred]);
  });

  it("puts in every ticked song, in the Feed's order", async () => {
    connectWithCover();
    picks();
    await saveWeekFor(ME, FEED, request({ trackIds: [tid(3), tid(1), tid(2)] }));
    expect(songRequests()).toEqual([["PUT", NEW_PLAYLIST_IDS[0], [uri(2), uri(1), uri(3)]]]);
  });

  it("puts in only the ticked songs, in the Feed's order rather than the order sent", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request({ trackIds: [tid(3), tid(2)] }))).toMatchObject({ kind: "ok" });
    expect(songRequests()).toEqual([["PUT", NEW_PLAYLIST_IDS[0], [uri(2), uri(3)]]]);
  });

  it("ignores ticked IDs they can't see this week (a stranger's, an upcoming one, last week's), keeping the rest", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request({ trackIds: [tid(9), tid(8), tid(7), tid(1)] }))).toMatchObject({ kind: "ok" });
    expect(songRequests()).toEqual([["PUT", NEW_PLAYLIST_IDS[0], [uri(1)]]]);
    expect(sentUris()).not.toContain(uri(9));
    expect(sentUris()).not.toContain(uri(8));
    expect(sentUris()).not.toContain(uri(7));
  });

  it("puts in a song sent twice once", async () => {
    connectWithCover();
    picks();
    await saveWeekFor(ME, FEED, request({ trackIds: [tid(1), tid(3), tid(1), tid(3)] }));
    expect(songRequests()).toEqual([["PUT", NEW_PLAYLIST_IDS[0], [uri(1), uri(3)]]]);
  });

  it("makes a new playlist every time, never changing the one made before", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request({ name: "First" }))).toEqual({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]), coverFailed: false });
    expect(await saveWeekFor(ME, FEED, request({ name: "Second", trackIds: [tid(1)] }))).toEqual({
      kind: "ok",
      url: urlOf(NEW_PLAYLIST_IDS[1]),
      coverFailed: false,
    });
    expect(web.to("create").map((sent) => (sent.body as { name?: unknown } | null)?.name)).toEqual(["First", "Second"]);
    expect(songRequests()).toEqual([
      ["PUT", NEW_PLAYLIST_IDS[0], [uri(2), uri(1), uri(3)]],
      ["PUT", NEW_PLAYLIST_IDS[1], [uri(1)]],
    ]);
  });

  it("neither reuses nor touches a playlist remembered for the week by the old saving", async () => {
    connectWithCover();
    picks();
    playlists.rows.push(remembered("Existing00000000000001"));
    expect(await saveWeekFor(ME, FEED, request())).toEqual({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]), coverFailed: false });
    expect(web.to("create")).toHaveLength(1);
    expect(songRequests().map(([, id]) => id)).toEqual([NEW_PLAYLIST_IDS[0]]);
    expect(web.to("contains")).toEqual([]);
    rememberedUntouched();
    expect(playlists.rows.map((row) => row.playlist_id)).toEqual(["Existing00000000000001"]);
  });

  it("sends Spotify nothing about who picked what: no captions, no Radia IDs, no likes", async () => {
    connectWithCover();
    picks();
    await saveWeekFor(ME, FEED, request({ cover: COVER }));
    expect(web.apiCalls().length, "Spotify was asked").toBeGreaterThan(0);
    const everything = web.sent.map((sent) => `${sent.url.href} ${sent.raw}`).join("\n");
    expect(everything).not.toContain(SECRET_CAPTION);
    for (const person of [ME, FRIEND, MATE, FRIEND_TOO]) expect(everything).not.toContain(person);
    for (const row of VISIBLE_PICKS) expect(everything).not.toContain(String(row.id));
    expect(everything).not.toMatch(/liked/i);
    // The new playlist carries its name, description and privacy, nothing else.
    const fields = Object.keys((web.to("create")[0]?.body as Record<string, unknown> | undefined) ?? {});
    expect(fields).toEqual(expect.arrayContaining(["name", "description", "public"]));
    expect(fields.filter((field) => !["name", "description", "public", "collaborative"].includes(field))).toEqual([]);
  });

  it("logs one save: who, which week, the Feed, and that it made a playlist", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request())).toMatchObject({ kind: "ok" });
    expect(saves.rows).toHaveLength(1);
    expect(saves.rows[0]).toMatchObject({ user_id: ME, target: "feed", created: true });
    expect(saves.rows[0]?.group_id ?? null).toBeNull();
    expect(sameTime(saves.rows[0]?.reveal_at, PREV)).toBe(true);
  });

  it("logs every creation as made, when the same week is saved twice", async () => {
    connectWithCover();
    picks();
    await saveWeekFor(ME, FEED, request());
    await saveWeekFor(ME, FEED, request());
    expect(web.to("create")).toHaveLength(2);
    expect(saves.rows.map((row) => row.created)).toEqual([true, true]);
  });

  it("records one spotify-save-week-server timing as user, after the answer", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request())).toMatchObject({ kind: "ok" });
    expect(await timings()).toEqual([{ kind: "spotify-save-week-server", ok: true, detail: "user" }]);
  });

  it("puts more than 100 songs in 100s: PUT the first 100, then POST the rest, in order, to the same playlist", async () => {
    connectWithCover();
    const many = Array.from({ length: 230 }, (_, index) =>
      pick(`${String(index).padStart(8, "0")}-0000-4000-8000-000000000000`, index + 100, new Date(Date.parse("2026-12-14T00:00:00.000Z") + index * 60_000).toISOString()),
    );
    // Given out of order: the Feed's order is when each person first picked.
    const shuffled = [...many.slice(115), ...many.slice(0, 115)];
    picks({ visible: shuffled, all: shuffled, likes: [], allLikes: [] });
    const ticked = [...shuffled].reverse().map((row) => String(row.spotify_track_id));
    expect(await saveWeekFor(ME, FEED, request({ trackIds: ticked }))).toMatchObject({ kind: "ok" });
    const expected = many.map((row) => `spotify:track:${row.spotify_track_id}`);
    expect(songRequests()).toEqual([
      ["PUT", NEW_PLAYLIST_IDS[0], expected.slice(0, 100)],
      ["POST", NEW_PLAYLIST_IDS[0], expected.slice(100, 200)],
      ["POST", NEW_PLAYLIST_IDS[0], expected.slice(200)],
    ]);
  });

  it("leaves out songs without a valid Spotify ID, even when sent, and makes the rest", async () => {
    connectWithCover();
    const mixed = [FRIEND_PICK, pick(MATE, 5, "2026-12-14T10:00:00.000Z", PREV, { spotify_track_id: "local-file" }), MY_PICK];
    picks({ visible: mixed, all: mixed });
    expect(await saveWeekFor(ME, FEED, request({ trackIds: [tid(2), "local-file", tid(1)] }))).toMatchObject({ kind: "ok" });
    expect(songRequests()).toEqual([["PUT", NEW_PLAYLIST_IDS[0], [uri(2), uri(1)]]]);
  });

  it("follows the dev reveal schedule (DEV_REVEAL_EVERY_MINUTES)", async () => {
    vi.stubEnv("DEV_REVEAL_EVERY_MINUTES", "10");
    const devReveal = "2026-12-22T06:00:00.000Z";
    const devPick = pick(FRIEND, 4, "2026-12-22T05:55:00.000Z", devReveal);
    connectWithCover();
    picks({ visible: [devPick, ...VISIBLE_PICKS], all: [devPick, ...ALL_PICKS] });
    expect(await saveWeekFor(ME, FEED, request({ trackIds: [tid(4)] }))).toEqual({ kind: "stale" });
    expect(await saveWeekFor(ME, FEED, request({ revealAt: devReveal, trackIds: [tid(4), tid(1)] }))).toMatchObject({ kind: "ok" });
    expect(songRequests()).toEqual([["PUT", NEW_PLAYLIST_IDS[0], [uri(4)]]]);
  });
});

describe("saveWeekFor: a group's playlist", () => {
  it("makes it with the chosen name (not the default) and privacy, with their own token", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, IN_GROUP, request({ name: "Club mix", isPublic: true }))).toEqual({
      kind: "ok",
      url: urlOf(NEW_PLAYLIST_IDS[0]),
      coverFailed: false,
    });
    expect(web.to("create")[0]?.body).toMatchObject({ name: "Club mix", description: "Songs of the week from Radia", public: true });
    onlyTheirToken();
  });

  it("puts in the members' ticked songs only, in the Feed's order", async () => {
    connectWithCover();
    const outside = pick(FRIEND, 6, "2026-12-14T11:00:00.000Z"); // a friend outside the group
    picks({ visible: [outside, ...VISIBLE_PICKS], all: [outside, ...ALL_PICKS] });
    await saveWeekFor(ME, IN_GROUP, request({ trackIds: [tid(6), tid(2), tid(9), tid(3), tid(1)] }));
    // ME (15th), MATE (16th) and FRIEND_TOO (17th).
    expect(songRequests()).toEqual([["PUT", NEW_PLAYLIST_IDS[0], [uri(1), uri(3), uri(2)]]]);
    expect(sentUris()).not.toContain(uri(6));
    expect(sentUris()).not.toContain(uri(9));
  });

  it("logs a group save", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, IN_GROUP, request())).toMatchObject({ kind: "ok" });
    expect(saves.rows).toHaveLength(1);
    expect(saves.rows[0]).toMatchObject({ user_id: ME, group_id: GROUP, target: "group", created: true });
    expect(sameTime(saves.rows[0]?.reveal_at, PREV)).toBe(true);
    rememberedUntouched();
  });
});

// ---------------------------------------------------------------------------
// saveWeekFor: the cover
// ---------------------------------------------------------------------------

describe("saveWeekFor: the cover", () => {
  it("uploads the cover to the new playlist after its songs are set, as the base64 JPEG with image/jpeg", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request({ cover: COVER }))).toEqual({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]), coverFailed: false });
    expect(web.to("image")).toHaveLength(1);
    const [image] = web.to("image");
    expect(imagePlaylistIdOf(image!)).toBe(NEW_PLAYLIST_IDS[0]);
    expect(image?.raw).toBe(COVER);
    expect(image?.contentType?.split(";")[0]?.trim().toLowerCase()).toBe("image/jpeg");
    const calls = web.apiCalls();
    const lastSongs = calls.map((sent) => sent.url.pathname.endsWith("/items")).lastIndexOf(true);
    expect(lastSongs, "the songs were set").toBeGreaterThanOrEqual(0);
    expect(calls.indexOf(image!)).toBeGreaterThan(lastSongs);
    onlyTheirToken();
  });

  it("still counts the playlist as made when the cover upload fails, saying the cover failed", async () => {
    connectWithCover();
    picks();
    web.reply.image = () => SERVER_ERROR;
    expect(await saveWeekFor(ME, FEED, request({ cover: COVER }))).toEqual({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]), coverFailed: true });
    expect(songRequests()).toEqual([["PUT", NEW_PLAYLIST_IDS[0], [uri(2), uri(1), uri(3)]]]);
    expect(saves.rows.map((row) => row.created)).toEqual([true]);
    expect(await timings()).toEqual([{ kind: "spotify-save-week-server", ok: true, detail: "user" }]);
  });

  it("ignores a cover from a connection without ugc-image-upload: the playlist is made without it", async () => {
    connect({ scopes: ALL_SCOPES });
    picks();
    expect(await saveWeekFor(ME, FEED, request({ cover: COVER }))).toEqual({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]), coverFailed: false });
    expect(web.to("create")).toHaveLength(1);
    expect(web.to("image")).toEqual([]);
  });

  it("uploads nothing when no cover was chosen", async () => {
    connectWithCover();
    picks();
    expect(await saveWeekFor(ME, FEED, request({ cover: null }))).toEqual({ kind: "ok", url: urlOf(NEW_PLAYLIST_IDS[0]), coverFailed: false });
    expect(web.to("image")).toEqual([]);
  });

  it("uploads no cover when making the playlist or setting its songs failed", async () => {
    connectWithCover();
    picks();
    web.reply.replace = () => SERVER_ERROR;
    expect(await saveWeekFor(ME, FEED, request({ cover: COVER }))).toEqual({ kind: "failed" });
    web.reply.create = () => SERVER_ERROR;
    expect(await saveWeekFor(ME, FEED, request({ cover: COVER }))).toEqual({ kind: "failed" });
    expect(web.to("image")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// saveWeekFor: when Spotify fails
// ---------------------------------------------------------------------------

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
  it.each(FAILURES)("after %s making the playlist, gives failed (a 401: expired or failed), logs nothing, and records the reason", async (_label, failure, kinds, reason) => {
    connectWithCover();
    picks();
    web.reply.create = () => failure;
    expectOutcome(await saveWeekFor(ME, FEED, request()), kinds);
    expect(saves.rows, "no save logged").toEqual([]);
    expect(await timings()).toEqual([{ kind: "spotify-save-week-server", ok: false, detail: reason }]);
  });

  it.each(FAILURES)("after %s setting the songs, gives failed (a 401: expired or failed), logs no save, and records the reason", async (_label, failure, kinds, reason) => {
    connectWithCover();
    picks();
    web.reply.replace = () => failure;
    expectOutcome(await saveWeekFor(ME, FEED, request()), kinds);
    expect(saves.rows, "no save logged").toEqual([]);
    expect(await timings()).toEqual([{ kind: "spotify-save-week-server", ok: false, detail: reason }]);
  });

  it("gives expired when the connection can't give a token any more, without asking Spotify's Web API", async () => {
    connectRevoked();
    picks();
    expect(await saveWeekFor(ME, FEED, request())).toEqual({ kind: "expired" });
    expect(web.apiCalls()).toEqual([]);
    nothingMade();
  });

  it("never asks Radia's keys or makes a playlist with them when the person's token fails", async () => {
    connectWithCover();
    picks();
    web.reply.create = () => UNAUTHORISED;
    expectOutcome(await saveWeekFor(ME, FEED, request()), ["expired", "failed"]);
    expect(web.to("create").length).toBeGreaterThan(0);
    expect(web.to("token")).toEqual([]);
    expect(web.apiCalls().every((sent) => sent.authorization === `Bearer ${tokenFor(ME)}`)).toBe(true);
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
    connectWithCover();
    picks();
    web.reply.create = () => SERVER_ERROR;
    expect(await saveWeekFor(ME, FEED, request())).toEqual({ kind: "failed" });
    expect(lines.join("\n")).not.toContain(tokenFor(ME));
  });
});
