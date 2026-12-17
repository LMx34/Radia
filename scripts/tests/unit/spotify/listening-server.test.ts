// Song suggestions and playlists from a person's own Spotify, on the server
// (src/features/spotify/listening-server.ts):
// - getSuggestionsFor: their most played songs of the last 7 days, from the
//   plays Radia saved merged with a live read of their last 50 plays;
// - getPlaylistsFor and getPlaylistSongsFor: their playlists and a
//   playlist's songs.
// Each asks Spotify only with the person's own token (never Radia's keys),
// shows nothing new when the switch is off or they aren't connected, and
// records one timing after the answer (spotify-suggestions-server or
// spotify-playlists-server, with "user" or the failure's reason); a hidden
// load (switched off, not connected, or no token) records none.
//
// Spotify's Web API and token endpoint are stand-ins (listening-kit.ts); the
// connection (session.ts) and startServerTiming are the real ones, with the
// fake Supabase and in-memory spotify_connections and spotify_plays tables.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlaylistSongsFor, getPlaylistsFor, getSuggestionsFor } from "@/features/spotify/listening-server";
import { testUser } from "../support/user";
import { connectionsTable, switchOff, switchOn, type ConnectionsTable, type Row } from "./kit";
import {
  DAY,
  HOUR,
  MINUTE,
  NOT_FOUND,
  OLD_SCOPES,
  QUOTA,
  RATE_LIMITED,
  SERVER_ERROR,
  UNAUTHORISED,
  connectionRow,
  fakeSpotifyApi,
  localFile,
  memoryTable,
  page,
  playlistEntry,
  recentlyPlayed,
  reply,
  spotifyEpisode,
  spotifyPlaylist,
  spotifyTrack,
  summaryOf,
  timingsRecorded,
  tokenFor,
  type ApiReply,
  type MemoryTable,
  type SpotifyApi,
} from "./listening-kit";

const NOW = Date.parse("2026-12-17T06:00:00.000Z");
const ME = testUser.id;
const SOMEONE_ELSE = "22222222-2222-4222-8222-222222222222";
const PLAYLIST_ID = "37i9dQZF1DXcBWIGoYBM5M";

let api: SpotifyApi;
let connections: ConnectionsTable;
let plays: MemoryTable;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  switchOn();
  api = fakeSpotifyApi();
  connections = connectionsTable();
  plays = memoryTable("spotify_plays", { key: ["user_id", "played_at"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

const ago = (ms: number) => new Date(NOW - ms).toISOString();

const connect = (userId = ME, options: Parameters<typeof connectionRow>[2] = {}) =>
  connections.rows.push(connectionRow(userId, NOW, options));

// A connection whose token has run out, and whose refresh Spotify refuses.
function connectRevoked(userId = ME) {
  connections.rows.push(connectionRow(userId, NOW, { left: 0 }));
  api.reply.token = () => reply(400, { error: "invalid_grant", error_description: "Refresh token revoked" });
}

// A play Radia saved for someone, as spotify_plays holds it.
const saved = (userId: string, id: string, playedAgo: number): Row => ({
  user_id: userId,
  played_at: ago(playedAgo),
  spotify_track_id: id,
  track: summaryOf(id),
});

// Every request carried the person's own token, and Radia's keys were never
// asked for a token.
function onlyTheirToken(userId = ME) {
  expect(api.apiCalls().length, "Spotify was asked").toBeGreaterThan(0);
  expect(api.apiCalls().map((request) => request.authorization)).toEqual(api.apiCalls().map(() => `Bearer ${tokenFor(userId)}`));
  expect(api.to("token")).toEqual([]);
}

const FAILURES: [string, ApiReply, string][] = [
  ["429 QUOTA_EXCEEDED", QUOTA, "quota"],
  ["429", RATE_LIMITED, "rate-limited"],
  ["401", UNAUTHORISED, "expired"],
  ["500", SERVER_ERROR, "error"],
  ["503", reply(503, "unavailable"), "error"],
  ["a network error", "network", "error"],
];

// ---------------------------------------------------------------------------

describe("getSuggestionsFor: who gets them", () => {
  it("is hidden when the switch is off, even for someone connected, without asking Spotify", async () => {
    switchOff();
    connect();
    plays.rows.push(saved(ME, "A", HOUR));
    api.reply.recent = () => recentlyPlayed([{ track: spotifyTrack("A"), playedAt: ago(HOUR) }]);
    expect(await getSuggestionsFor(ME)).toEqual({ kind: "hidden" });
    expect(api.sent).toEqual([]);
    expect(await timingsRecorded(), "no timing").toEqual([]);
  });

  it("is hidden for someone not connected, without asking Spotify", async () => {
    connect(SOMEONE_ELSE);
    plays.rows.push(saved(ME, "A", HOUR));
    api.reply.recent = () => recentlyPlayed([{ track: spotifyTrack("A"), playedAt: ago(HOUR) }]);
    expect(await getSuggestionsFor(ME)).toEqual({ kind: "hidden" });
    expect(api.apiCalls()).toEqual([]);
    expect(await timingsRecorded(), "no timing").toEqual([]);
  });

  it("is hidden when the connection can't give a token (Spotify refused its refresh), even with saved plays", async () => {
    connectRevoked();
    plays.rows.push(saved(ME, "A", HOUR), saved(ME, "A", 2 * HOUR));
    api.reply.recent = () => recentlyPlayed([]);
    expect(await getSuggestionsFor(ME)).toEqual({ kind: "hidden" });
    expect(api.to("recent")).toEqual([]);
    expect(await timingsRecorded(), "no timing").toEqual([]);
  });
});

describe("getSuggestionsFor: the songs", () => {
  it("reads the person's last 50 plays from Spotify with their own token, never Radia's keys", async () => {
    connect();
    api.reply.recent = () => recentlyPlayed([{ track: spotifyTrack("A"), playedAt: ago(HOUR) }]);
    expect(await getSuggestionsFor(ME)).toEqual({ kind: "ok", suggestions: [{ track: summaryOf("A"), plays: 1 }] });
    const [request] = api.to("recent");
    expect(api.to("recent")).toHaveLength(1);
    expect(request.method).toBe("GET");
    expect(request.url.searchParams.get("limit")).toBe("50");
    onlyTheirToken();
  });

  it("merges the saved plays with the live read, counting a play in both once, and orders by plays then most recent", async () => {
    connect();
    plays.rows.push(
      // As Postgres gives the time back.
      { ...saved(ME, "A", HOUR), played_at: ago(HOUR).replace(".000Z", "+00:00") },
      saved(ME, "A", 2 * HOUR),
      saved(ME, "B", 3 * HOUR),
    );
    api.reply.recent = () =>
      recentlyPlayed([
        { track: spotifyTrack("C"), playedAt: ago(10 * MINUTE) },
        { track: spotifyTrack("C"), playedAt: ago(20 * MINUTE) },
        { track: spotifyTrack("C"), playedAt: ago(30 * MINUTE) },
        { track: spotifyTrack("A"), playedAt: ago(HOUR) }, // also saved
        { track: spotifyTrack("B"), playedAt: ago(4 * HOUR) },
      ]);
    expect(await getSuggestionsFor(ME)).toEqual({
      kind: "ok",
      suggestions: [
        { track: summaryOf("C"), plays: 3 },
        { track: summaryOf("A"), plays: 2 },
        { track: summaryOf("B"), plays: 2 },
      ],
    });
  });

  it("counts only the person's own saved plays, from the last 7 days", async () => {
    connect();
    plays.rows.push(
      saved(ME, "Mine", HOUR),
      saved(ME, "Old", 7 * DAY),
      saved(ME, "Old", 8 * DAY),
      saved(ME, "Old", 9 * DAY),
      saved(SOMEONE_ELSE, "Theirs", HOUR),
      saved(SOMEONE_ELSE, "Theirs", 2 * HOUR),
    );
    api.reply.recent = () => recentlyPlayed([]);
    expect(await getSuggestionsFor(ME)).toEqual({ kind: "ok", suggestions: [{ track: summaryOf("Mine"), plays: 1 }] });
  });

  it("counts from the moment it's given", async () => {
    connect();
    plays.rows.push(saved(ME, "LastWeek", 7 * DAY + 12 * HOUR), saved(ME, "Today", HOUR));
    api.reply.recent = () => recentlyPlayed([]);
    // A day earlier, the play 7½ days before now was 6½ days old, and the
    // one an hour ago hadn't happened.
    expect(await getSuggestionsFor(ME, new Date(NOW - DAY))).toEqual({
      kind: "ok",
      suggestions: [{ track: summaryOf("LastWeek"), plays: 1 }],
    });
  });

  it("gives up to 3, and none when nothing was played (no error)", async () => {
    connect();
    api.reply.recent = () =>
      recentlyPlayed([
        ...["A", "A", "A", "A", "B", "B", "B", "C", "C", "D"].map((id, index) => ({ track: spotifyTrack(id), playedAt: ago((index + 1) * MINUTE) })),
      ]);
    const result = await getSuggestionsFor(ME);
    expect(result).toEqual({
      kind: "ok",
      suggestions: [
        { track: summaryOf("A"), plays: 4 },
        { track: summaryOf("B"), plays: 3 },
        { track: summaryOf("C"), plays: 2 },
      ],
    });
    api.reply.recent = () => recentlyPlayed([]);
    expect(await getSuggestionsFor(ME)).toEqual({ kind: "ok", suggestions: [] });
  });

  it("leaves out podcast episodes and local files from the live read", async () => {
    connect();
    api.reply.recent = () =>
      recentlyPlayed([
        { track: spotifyEpisode("Ep1"), playedAt: ago(MINUTE) },
        { track: spotifyEpisode("Ep1"), playedAt: ago(2 * MINUTE) },
        { track: localFile("Demo"), playedAt: ago(3 * MINUTE) },
        { track: localFile("Demo"), playedAt: ago(4 * MINUTE) },
        { track: spotifyTrack("A"), playedAt: ago(HOUR) },
      ]);
    expect(await getSuggestionsFor(ME)).toEqual({ kind: "ok", suggestions: [{ track: summaryOf("A"), plays: 1 }] });
  });

  it("gives an explicit song's mark and a song with no cover a null cover", async () => {
    connect();
    api.reply.recent = () =>
      recentlyPlayed([
        { track: spotifyTrack("E", { explicit: true }), playedAt: ago(MINUTE) },
        { track: spotifyTrack("E", { explicit: true }), playedAt: ago(2 * MINUTE) },
        { track: spotifyTrack("N", { album: { name: "Album N", images: [] } }), playedAt: ago(3 * MINUTE) },
      ]);
    expect(await getSuggestionsFor(ME)).toEqual({
      kind: "ok",
      suggestions: [
        { track: summaryOf("E", { explicit: true }), plays: 2 },
        { track: summaryOf("N", { coverSmallUrl: null }), plays: 1 },
      ],
    });
  });

  it("uses the live read alone for someone who has just connected (nothing saved yet)", async () => {
    connect();
    api.reply.recent = () =>
      recentlyPlayed([
        { track: spotifyTrack("B"), playedAt: ago(MINUTE) },
        { track: spotifyTrack("A"), playedAt: ago(2 * MINUTE) },
        { track: spotifyTrack("A"), playedAt: ago(3 * MINUTE) },
      ]);
    expect(await getSuggestionsFor(ME)).toEqual({
      kind: "ok",
      suggestions: [
        { track: summaryOf("A"), plays: 2 },
        { track: summaryOf("B"), plays: 1 },
      ],
    });
  });
});

describe("getSuggestionsFor: when the live read fails", () => {
  it.each(FAILURES)("uses the saved plays alone after %s, with no error", async (_label, failure) => {
    connect();
    plays.rows.push(saved(ME, "A", HOUR), saved(ME, "A", 2 * HOUR), saved(ME, "B", 3 * HOUR));
    api.reply.recent = () => failure;
    expect(await getSuggestionsFor(ME)).toEqual({
      kind: "ok",
      suggestions: [
        { track: summaryOf("A"), plays: 2 },
        { track: summaryOf("B"), plays: 1 },
      ],
    });
  });

  it.each(FAILURES)("records the load as failed after %s, with its reason", async (_label, failure, reason) => {
    connect();
    plays.rows.push(saved(ME, "A", HOUR));
    api.reply.recent = () => failure;
    await getSuggestionsFor(ME);
    expect(await timingsRecorded()).toEqual([{ kind: "spotify-suggestions-server", ok: false, detail: reason }]);
  });
});

describe("getSuggestionsFor: its timing", () => {
  it("records one spotify-suggestions-server timing as user when it loads, after the answer", async () => {
    connect();
    api.reply.recent = () => recentlyPlayed([{ track: spotifyTrack("A"), playedAt: ago(HOUR) }]);
    await getSuggestionsFor(ME);
    expect(await timingsRecorded()).toEqual([{ kind: "spotify-suggestions-server", ok: true, detail: "user" }]);
  });
});

// ---------------------------------------------------------------------------

// 50 playlists from Spotify, a few of them Spotify's own.
const FIRST_PAGE = Array.from({ length: 50 }, (_, index) =>
  spotifyPlaylist(`P${index}`, { owner: index % 10 === 3 ? "spotify" : "ben-on-spotify", songs: index }),
);

describe("getPlaylistsFor: who gets them", () => {
  it("is hidden when the switch is off, without asking Spotify", async () => {
    switchOff();
    connect();
    api.reply.playlists = () => page(FIRST_PAGE, { limit: 50, total: 50 });
    expect(await getPlaylistsFor(ME, 0)).toEqual({ kind: "hidden" });
    expect(api.sent).toEqual([]);
    expect(await timingsRecorded(), "no timing").toEqual([]);
  });

  it("is hidden for someone not connected, without asking Spotify", async () => {
    connect(SOMEONE_ELSE);
    api.reply.playlists = () => page(FIRST_PAGE, { limit: 50, total: 50 });
    expect(await getPlaylistsFor(ME, 0)).toEqual({ kind: "hidden" });
    expect(api.apiCalls()).toEqual([]);
    expect(await timingsRecorded(), "no timing").toEqual([]);
  });

  it("is hidden when the connection can't give a token", async () => {
    connectRevoked();
    api.reply.playlists = () => page(FIRST_PAGE, { limit: 50, total: 50 });
    expect(await getPlaylistsFor(ME, 0)).toEqual({ kind: "hidden" });
    expect(api.to("playlists")).toEqual([]);
    expect(await timingsRecorded(), "no timing").toEqual([]);
  });

  it("asks someone whose connection lacks playlist-read-private to reconnect, without asking Spotify or recording a timing", async () => {
    connect(ME, { scopes: OLD_SCOPES });
    api.reply.playlists = () => page(FIRST_PAGE, { limit: 50, total: 50 });
    expect(await getPlaylistsFor(ME, 0)).toEqual({ kind: "reconnect" });
    expect(api.apiCalls()).toEqual([]);
    expect(await timingsRecorded()).toEqual([]);
  });
});

describe("getPlaylistsFor: the list", () => {
  it("asks for 50 of the person's playlists from the offset, with their own token", async () => {
    connect();
    api.reply.playlists = () => page(FIRST_PAGE, { limit: 50, total: 120 });
    await getPlaylistsFor(ME, 0);
    const [request] = api.to("playlists");
    expect(api.to("playlists")).toHaveLength(1);
    expect(request.url.searchParams.get("limit")).toBe("50");
    expect(request.url.searchParams.get("offset") ?? "0").toBe("0");
    onlyTheirToken();
  });

  it("gives each playlist's ID, name, cover and number of songs, in Spotify's order, leaving out Spotify's own", async () => {
    connect();
    api.reply.playlists = () =>
      page(
        [
          spotifyPlaylist("Road", { name: "Road trip", songs: 34 }),
          spotifyPlaylist("TodaysHits", { name: "Today’s Top Hits", owner: "spotify", songs: 50 }),
          spotifyPlaylist("Followed", { name: "Lewis’s mix", owner: "lewis-on-spotify", songs: 1 }),
          spotifyPlaylist("Bare", { name: "No picture", songs: 0, images: null }),
          spotifyPlaylist("Empty", { name: "Empty pictures", songs: 5, images: [] }),
        ],
        { limit: 50, total: 5 },
      );
    expect(await getPlaylistsFor(ME, 0)).toEqual({
      kind: "ok",
      playlists: [
        { id: "Road", name: "Road trip", coverUrl: "https://image-cdn.spotify.test/Road", songs: 34 },
        { id: "Followed", name: "Lewis’s mix", coverUrl: "https://image-cdn.spotify.test/Followed", songs: 1 },
        { id: "Bare", name: "No picture", coverUrl: null, songs: 0 },
        { id: "Empty", name: "Empty pictures", coverUrl: null, songs: 5 },
      ],
      next: null,
    });
  });

  it("gives the next offset, 50 on, while Spotify has more (even with Spotify's own left out)", async () => {
    connect();
    api.reply.playlists = () => page(FIRST_PAGE, { limit: 50, total: 120 });
    const result = await getPlaylistsFor(ME, 0);
    expect(result).toMatchObject({ kind: "ok", next: 50 });
    expect((result as { playlists?: unknown[] } | undefined)?.playlists).toHaveLength(45);
  });

  it("asks from a later offset, and gives no next offset on the last page", async () => {
    connect();
    const last = Array.from({ length: 20 }, (_, index) => spotifyPlaylist(`Q${index}`));
    api.reply.playlists = () => page(last, { offset: 100, limit: 50, total: 120 });
    const result = await getPlaylistsFor(ME, 100);
    expect(api.to("playlists")[0]?.url.searchParams.get("offset")).toBe("100");
    expect(result).toMatchObject({ kind: "ok", next: null });
    expect((result as { playlists?: unknown[] } | undefined)?.playlists).toHaveLength(20);
  });

  it("gives an empty list when the person has no playlists", async () => {
    connect();
    api.reply.playlists = () => page([], { limit: 50, total: 0 });
    expect(await getPlaylistsFor(ME, 0)).toEqual({ kind: "ok", playlists: [], next: null });
  });

  it("records one spotify-playlists-server timing as user", async () => {
    connect();
    api.reply.playlists = () => page(FIRST_PAGE, { limit: 50, total: 50 });
    await getPlaylistsFor(ME, 0);
    expect(await timingsRecorded()).toEqual([{ kind: "spotify-playlists-server", ok: true, detail: "user" }]);
  });
});

describe("getPlaylistsFor: when Spotify fails", () => {
  it.each(FAILURES)("gives failed after %s, and records the reason", async (_label, failure, reason) => {
    connect();
    api.reply.playlists = () => failure;
    expect(await getPlaylistsFor(ME, 0)).toEqual({ kind: "failed" });
    expect(await timingsRecorded()).toEqual([{ kind: "spotify-playlists-server", ok: false, detail: reason }]);
    expect(api.to("token")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------

// The playlist itself (GET /v1/playlists/{id}), for its name.
const playlistReply = (name = "Road trip") => reply(200, spotifyPlaylist(PLAYLIST_ID, { name }));

describe("getPlaylistSongsFor: who gets them", () => {
  it("is hidden when the switch is off, without asking Spotify", async () => {
    switchOff();
    connect();
    api.reply.playlist = () => playlistReply();
    api.reply.items = () => page([playlistEntry(spotifyTrack("A"))], { limit: 100, total: 1 });
    expect(await getPlaylistSongsFor(ME, PLAYLIST_ID, 0)).toEqual({ kind: "hidden" });
    expect(api.sent).toEqual([]);
    expect(await timingsRecorded(), "no timing").toEqual([]);
  });

  it("is hidden for someone not connected, without asking Spotify", async () => {
    connect(SOMEONE_ELSE);
    api.reply.playlist = () => playlistReply();
    api.reply.items = () => page([playlistEntry(spotifyTrack("A"))], { limit: 100, total: 1 });
    expect(await getPlaylistSongsFor(ME, PLAYLIST_ID, 0)).toEqual({ kind: "hidden" });
    expect(api.apiCalls()).toEqual([]);
    expect(await timingsRecorded(), "no timing").toEqual([]);
  });

  it("asks someone whose connection lacks playlist-read-private to reconnect, without asking Spotify or recording a timing", async () => {
    connect(ME, { scopes: OLD_SCOPES });
    api.reply.playlist = () => playlistReply();
    api.reply.items = () => page([playlistEntry(spotifyTrack("A"))], { limit: 100, total: 1 });
    expect(await getPlaylistSongsFor(ME, PLAYLIST_ID, 0)).toEqual({ kind: "reconnect" });
    expect(api.apiCalls()).toEqual([]);
    expect(await timingsRecorded()).toEqual([]);
  });
});

describe("getPlaylistSongsFor: the songs", () => {
  it("asks for 100 of the playlist's songs from the offset, with the person's own token", async () => {
    connect();
    api.reply.playlist = () => playlistReply();
    api.reply.items = () => page([playlistEntry(spotifyTrack("A"))], { offset: 200, limit: 100, total: 201 });
    await getPlaylistSongsFor(ME, PLAYLIST_ID, 200);
    const [request] = api.to("items");
    expect(api.to("items")).toHaveLength(1);
    expect(request.url.pathname).toBe(`/v1/playlists/${PLAYLIST_ID}/items`);
    expect(request.url.searchParams.get("limit")).toBe("100");
    expect(request.url.searchParams.get("offset")).toBe("200");
    onlyTheirToken();
  });

  it("gives the playlist's name and its songs like search results, skipping episodes, local files, missing and unavailable songs", async () => {
    connect();
    api.reply.playlist = () => playlistReply("Road trip");
    api.reply.items = () =>
      page(
        [
          playlistEntry(spotifyTrack("A")),
          playlistEntry(spotifyEpisode("Ep1")),
          playlistEntry(localFile("Demo")),
          playlistEntry(null),
          playlistEntry(spotifyTrack("Gone", { is_playable: false })),
          playlistEntry(spotifyTrack("E", { explicit: true })),
          playlistEntry(spotifyTrack("N", { album: { name: "Album N", images: [] } })),
        ],
        { limit: 100, total: 7 },
      );
    expect(await getPlaylistSongsFor(ME, PLAYLIST_ID, 0)).toEqual({
      kind: "ok",
      name: "Road trip",
      songs: [summaryOf("A"), summaryOf("E", { explicit: true }), summaryOf("N", { coverSmallUrl: null })],
      next: null,
    });
  });

  it("gives the next offset, 100 on, while the playlist has more", async () => {
    connect();
    const songs = Array.from({ length: 100 }, (_, index) => playlistEntry(spotifyTrack(`T${index}`)));
    api.reply.playlist = () => playlistReply();
    api.reply.items = () => page(songs, { limit: 100, total: 250 });
    const result = await getPlaylistSongsFor(ME, PLAYLIST_ID, 0);
    expect(result).toMatchObject({ kind: "ok", name: "Road trip", next: 100 });
    expect((result as { songs?: unknown[] } | undefined)?.songs).toHaveLength(100);
  });

  it("gives no songs for an empty playlist", async () => {
    connect();
    api.reply.playlist = () => playlistReply("Nothing yet");
    api.reply.items = () => page([], { limit: 100, total: 0 });
    expect(await getPlaylistSongsFor(ME, PLAYLIST_ID, 0)).toEqual({ kind: "ok", name: "Nothing yet", songs: [], next: null });
  });

  it("gives not-found for a playlist Spotify won't list (404), recorded as a success", async () => {
    connect();
    api.reply.playlist = () => NOT_FOUND;
    api.reply.items = () => NOT_FOUND;
    expect(await getPlaylistSongsFor(ME, PLAYLIST_ID, 0)).toEqual({ kind: "not-found" });
    expect(await timingsRecorded()).toEqual([{ kind: "spotify-playlists-server", ok: true, detail: "user" }]);
  });

  it("records one spotify-playlists-server timing as user for a page of songs", async () => {
    connect();
    api.reply.playlist = () => playlistReply();
    api.reply.items = () => page([playlistEntry(spotifyTrack("A"))], { limit: 100, total: 1 });
    await getPlaylistSongsFor(ME, PLAYLIST_ID, 0);
    expect(await timingsRecorded()).toEqual([{ kind: "spotify-playlists-server", ok: true, detail: "user" }]);
  });
});

describe("getPlaylistSongsFor: when Spotify fails", () => {
  it.each(FAILURES)("gives failed after %s, and records the reason", async (_label, failure, reason) => {
    connect();
    api.reply.playlist = () => failure;
    api.reply.items = () => failure;
    expect(await getPlaylistSongsFor(ME, PLAYLIST_ID, 0)).toEqual({ kind: "failed" });
    expect(await timingsRecorded()).toEqual([{ kind: "spotify-playlists-server", ok: false, detail: reason }]);
    expect(api.to("token")).toEqual([]);
  });
});
