// The routes for suggestions and playlists from a person's own Spotify:
//   GET  /api/spotify/suggestions
//   GET  /api/spotify/playlists?offset=N
//   GET  /api/spotify/playlists/[id]?offset=N
//   POST /api/spotify/plays             (the hourly job, Supabase Cron)
// Logged out is 401; switched off or not connected is 404, without asking
// Spotify; a connection without playlist-read-private is 403 { reconnect };
// a playlist Spotify won't list is 404 with its message; Spotify failing is
// 502 { error }. The job's route needs the timer's password.
//
// Everything behind the routes is real (listening-server.ts, session.ts),
// with stand-ins for Spotify's addresses, the fake Supabase and in-memory
// tables. Only the notification keys (where the timer's password comes from)
// are swapped.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as getSuggestions } from "@/app/api/spotify/suggestions/route";
import { GET as getPlaylists } from "@/app/api/spotify/playlists/route";
import { GET as getPlaylistSongs } from "@/app/api/spotify/playlists/[id]/route";
import { POST as savePlays } from "@/app/api/spotify/plays/route";
import { fake } from "../support/fake-supabase";
import { signOut, testUser } from "../support/user";
import { claimsFor, connectionsTable, switchOff, switchOn, type ConnectionsTable } from "./kit";
import {
  HOUR,
  MINUTE,
  NOT_FOUND,
  OLD_SCOPES,
  QUOTA,
  SERVER_ERROR,
  connectionRow,
  fakeSpotifyApi,
  memoryTable,
  page,
  playlistEntry,
  recentlyPlayed,
  reply,
  spotifyPlaylist,
  spotifyTrack,
  summaryOf,
  type MemoryTable,
  type SpotifyApi,
} from "./listening-kit";

const keys = vi.hoisted(() => ({ getNotificationKeys: vi.fn() }));
vi.mock("@/features/notifications/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/notifications/server")>()),
  getNotificationKeys: keys.getNotificationKeys,
}));

const NOW = Date.parse("2026-12-17T06:00:00.000Z");
const ME = testUser.id;
const SOMEONE_ELSE = "22222222-2222-4222-8222-222222222222";
const PLAYLIST_ID = "37i9dQZF1DXcBWIGoYBM5M";
const CRON_SECRET = "the-cron-secret-for-radia-tests-0123456789";
const ORIGIN = "https://radia.test";

let api: SpotifyApi;
let connections: ConnectionsTable;
let plays: MemoryTable;
let syncs: MemoryTable;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  switchOn();
  claimsFor(ME);
  api = fakeSpotifyApi();
  connections = connectionsTable();
  plays = memoryTable("spotify_plays", { key: ["user_id", "played_at"] });
  syncs = memoryTable("spotify_play_syncs", { autoId: true });
  keys.getNotificationKeys.mockResolvedValue({ publicKey: "public", privateKey: "private", cronSecret: CRON_SECRET });
  for (const level of ["error", "warn", "log", "info"] as const) vi.spyOn(console, level).mockImplementation(() => {});

  api.reply.recent = () =>
    recentlyPlayed([
      { track: spotifyTrack("A"), playedAt: new Date(NOW - 10 * MINUTE).toISOString() },
      { track: spotifyTrack("A"), playedAt: new Date(NOW - 20 * MINUTE).toISOString() },
      { track: spotifyTrack("B"), playedAt: new Date(NOW - HOUR).toISOString() },
    ]);
  api.reply.playlists = () =>
    page([spotifyPlaylist("Road", { name: "Road trip", songs: 34 }), spotifyPlaylist("Hits", { owner: "spotify" })], {
      limit: 50,
      total: 2,
    });
  api.reply.playlist = () => reply(200, spotifyPlaylist(PLAYLIST_ID, { name: "Road trip" }));
  api.reply.items = () => page([playlistEntry(spotifyTrack("A")), playlistEntry(spotifyTrack("C"))], { limit: 100, total: 2 });
});

afterEach(() => {
  vi.useRealTimers();
});

const connect = (options: Parameters<typeof connectionRow>[2] = {}) => connections.rows.push(connectionRow(ME, NOW, options));

function logOut() {
  signOut();
  fake().answer("auth:getClaims", { data: { claims: null } });
}

const suggestions = () => getSuggestions(new NextRequest(`${ORIGIN}/api/spotify/suggestions`));
const playlists = (query = "") => getPlaylists(new NextRequest(`${ORIGIN}/api/spotify/playlists${query}`));
const playlistSongs = (id: string, query = "") =>
  getPlaylistSongs(new NextRequest(`${ORIGIN}/api/spotify/playlists/${encodeURIComponent(id)}${query}`), {
    params: Promise.resolve({ id }),
  });
const cron = (authorization: string | null = `Bearer ${CRON_SECRET}`) =>
  savePlays(
    new NextRequest(`${ORIGIN}/api/spotify/plays`, {
      method: "POST",
      headers: authorization === null ? {} : { authorization },
    }),
  );

const body = async (response: Response) => (await response.json().catch(() => null)) as Record<string, unknown> | null;

// ---------------------------------------------------------------------------

describe("GET /api/spotify/suggestions", () => {
  it("answers 401 to a logged-out visitor, without asking Spotify", async () => {
    connect();
    logOut();
    expect((await suggestions()).status).toBe(401);
    expect(api.sent).toEqual([]);
  });

  it("answers 404 when the switch is off, without asking Spotify", async () => {
    connect();
    switchOff();
    expect((await suggestions()).status).toBe(404);
    expect(api.sent).toEqual([]);
  });

  it("answers 404 to someone not connected, without asking Spotify", async () => {
    connections.rows.push(connectionRow(SOMEONE_ELSE, NOW));
    expect((await suggestions()).status).toBe(404);
    expect(api.apiCalls()).toEqual([]);
  });

  it("answers 404 when the connection can't give a token", async () => {
    connect({ left: 0 });
    api.reply.token = () => reply(400, { error: "invalid_grant" });
    expect((await suggestions()).status).toBe(404);
    expect(api.to("recent")).toEqual([]);
  });

  it("gives the signed-in person's most played songs with their counts", async () => {
    connect();
    const response = await suggestions();
    expect(response.status).toBe(200);
    expect(await body(response)).toEqual({
      suggestions: [
        { track: summaryOf("A"), plays: 2 },
        { track: summaryOf("B"), plays: 1 },
      ],
    });
  });

  it("still answers 200 with the saved plays when Spotify's live read fails", async () => {
    connect();
    plays.rows.push({ user_id: ME, played_at: new Date(NOW - HOUR).toISOString(), spotify_track_id: "S", track: summaryOf("S") });
    api.reply.recent = () => QUOTA;
    const response = await suggestions();
    expect(response.status).toBe(200);
    expect(await body(response)).toEqual({ suggestions: [{ track: summaryOf("S"), plays: 1 }] });
  });
});

// ---------------------------------------------------------------------------

describe("GET /api/spotify/playlists", () => {
  it("answers 401 to a logged-out visitor, without asking Spotify", async () => {
    connect();
    logOut();
    expect((await playlists()).status).toBe(401);
    expect(api.sent).toEqual([]);
  });

  it("answers 404 when the switch is off or the person isn't connected, without asking Spotify", async () => {
    connections.rows.push(connectionRow(SOMEONE_ELSE, NOW));
    expect((await playlists()).status).toBe(404);
    connect();
    switchOff();
    expect((await playlists()).status).toBe(404);
    expect(api.sent).toEqual([]);
  });

  it("answers 403 { reconnect: true } when the connection lacks playlist-read-private, without asking Spotify", async () => {
    connect({ scopes: OLD_SCOPES });
    const response = await playlists();
    expect(response.status).toBe(403);
    expect(await body(response)).toEqual({ reconnect: true });
    expect(api.apiCalls()).toEqual([]);
  });

  it("gives the person's playlists and the next offset, leaving out Spotify's own", async () => {
    connect();
    const response = await playlists();
    expect(response.status).toBe(200);
    expect(await body(response)).toEqual({
      playlists: [{ id: "Road", name: "Road trip", coverUrl: "https://image-cdn.spotify.test/Road", songs: 34 }],
      next: null,
    });
  });

  it("asks Spotify from the offset given", async () => {
    connect();
    api.reply.playlists = () =>
      page(Array.from({ length: 50 }, (_, index) => spotifyPlaylist(`P${index}`)), { offset: 50, limit: 50, total: 150 });
    const response = await playlists("?offset=50");
    expect(api.to("playlists")[0]?.url.searchParams.get("offset")).toBe("50");
    expect(await body(response)).toMatchObject({ next: 100 });
  });

  it("answers 502 with an error when Spotify fails", async () => {
    connect();
    api.reply.playlists = () => SERVER_ERROR;
    const response = await playlists();
    expect(response.status).toBe(502);
    expect(typeof (await body(response))?.error).toBe("string");
  });
});

// ---------------------------------------------------------------------------

describe("GET /api/spotify/playlists/[id]", () => {
  it("answers 401 to a logged-out visitor, without asking Spotify", async () => {
    connect();
    logOut();
    expect((await playlistSongs(PLAYLIST_ID)).status).toBe(401);
    expect(api.sent).toEqual([]);
  });

  it("answers 404 with {} when the switch is off or the person isn't connected, without asking Spotify", async () => {
    connections.rows.push(connectionRow(SOMEONE_ELSE, NOW));
    const notConnected = await playlistSongs(PLAYLIST_ID);
    expect(notConnected.status).toBe(404);
    expect(await body(notConnected)).toEqual({});
    connect();
    switchOff();
    const off = await playlistSongs(PLAYLIST_ID);
    expect(off.status).toBe(404);
    expect(await body(off)).toEqual({});
    expect(api.sent).toEqual([]);
  });

  it("answers 403 { reconnect: true } when the connection lacks playlist-read-private, without asking Spotify", async () => {
    connect({ scopes: OLD_SCOPES });
    const response = await playlistSongs(PLAYLIST_ID);
    expect(response.status).toBe(403);
    expect(await body(response)).toEqual({ reconnect: true });
    expect(api.apiCalls()).toEqual([]);
  });

  it("gives the playlist's name, its songs and the next offset", async () => {
    connect();
    const response = await playlistSongs(PLAYLIST_ID);
    expect(response.status).toBe(200);
    expect(await body(response)).toEqual({ name: "Road trip", songs: [summaryOf("A"), summaryOf("C")], next: null });
  });

  it("asks Spotify from the offset given", async () => {
    connect();
    api.reply.items = () =>
      page(Array.from({ length: 100 }, (_, index) => playlistEntry(spotifyTrack(`T${index}`))), { offset: 100, limit: 100, total: 300 });
    const response = await playlistSongs(PLAYLIST_ID, "?offset=100");
    expect(api.to("items")[0]?.url.searchParams.get("offset")).toBe("100");
    expect(await body(response)).toMatchObject({ name: "Road trip", next: 200 });
  });

  it("answers 404 with Spotify’s refusal for a playlist Spotify won't list", async () => {
    connect();
    api.reply.playlist = () => NOT_FOUND;
    api.reply.items = () => NOT_FOUND;
    const response = await playlistSongs(PLAYLIST_ID);
    expect(response.status).toBe(404);
    expect(await body(response)).toEqual({ error: "Spotify won’t show this playlist’s songs." });
  });

  it("answers 502 with an error when Spotify fails", async () => {
    connect();
    api.reply.playlist = () => QUOTA;
    api.reply.items = () => QUOTA;
    const response = await playlistSongs(PLAYLIST_ID);
    expect(response.status).toBe(502);
    expect(typeof (await body(response))?.error).toBe("string");
  });

  it("answers 404 for a playlist ID that isn't 1 to 64 letters and digits, without asking Spotify", async () => {
    connect();
    for (const id of ["", "../me", "abc-def", "abc def", "abc%2Fdef", "a".repeat(65), "ünïcode"]) {
      const response = await playlistSongs(id);
      expect(response.status, JSON.stringify(id)).toBe(404);
    }
    expect(api.apiCalls()).toEqual([]);
    // A good one, 64 long, is asked for.
    expect((await playlistSongs("a".repeat(64))).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------

describe("POST /api/spotify/plays", () => {
  it("answers 401 without the timer's password, or with a wrong one, and saves nothing", async () => {
    connect();
    for (const authorization of [null, "Bearer guess", CRON_SECRET, `Bearer ${CRON_SECRET.slice(0, -1)}`, `Basic ${CRON_SECRET}`]) {
      expect((await cron(authorization)).status, String(authorization)).toBe(401);
    }
    expect(api.sent).toEqual([]);
    expect(plays.writes).toEqual([]);
    expect(syncs.writes).toEqual([]);
  });

  it("answers 401 when there's no password set up yet", async () => {
    connect();
    keys.getNotificationKeys.mockResolvedValue(null);
    expect((await cron()).status).toBe(401);
    expect(api.sent).toEqual([]);
  });

  it("saves everyone's recent plays with the password, and says what it did", async () => {
    connect();
    const response = await cron();
    expect(response.status).toBe(200);
    expect(await body(response)).toEqual({
      people: 1,
      saved: 3,
      failures: { expired: 0, quota: 0, "rate-limited": 0, error: 0 },
    });
    expect(plays.rows.filter((row) => row.user_id === ME)).toHaveLength(3);
  });

  it("does nothing when the switch is off", async () => {
    connect();
    switchOff();
    await cron();
    expect(api.sent).toEqual([]);
    expect(plays.writes).toEqual([]);
    expect(syncs.writes).toEqual([]);
    // With it on, the same call does save, so this can't pass by doing nothing at all.
    switchOn();
    expect((await cron()).status).toBe(200);
    expect(plays.rows).toHaveLength(3);
  });
});
