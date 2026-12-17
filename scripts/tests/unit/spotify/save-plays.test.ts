// The hourly job that saves each connected person's recent plays
// (savePlaysForEveryone in src/features/spotify/listening-server.ts):
// - one recently-played read per connection (limit 50), with that person's
//   own token, `after` just after the newest play already saved for them
//   (none for someone with no saved plays);
// - each play saved once (person + played_at), songs only, with the Spotify
//   track ID and the song's summary;
// - one person's failure doesn't stop the others, and is counted by reason;
// - one run row for the admin centre (spotify_play_syncs: people,
//   plays_saved, expired, quota, rate_limited, errors);
// - nothing at all when the switch is off.
//
// Spotify's Web API and token endpoint are stand-ins (listening-kit.ts); the
// connection (session.ts) is the real one, with the fake Supabase and
// in-memory spotify_connections, spotify_plays and spotify_play_syncs tables.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { savePlaysForEveryone } from "@/features/spotify/listening-server";
import { connectionsTable, switchOff, switchOn, type ConnectionsTable, type Row } from "./kit";
import {
  HOUR,
  MINUTE,
  QUOTA,
  RATE_LIMITED,
  SERVER_ERROR,
  UNAUTHORISED,
  connectionRow,
  fakeSpotifyApi,
  localFile,
  memoryTable,
  recentlyPlayed,
  reply,
  spotifyEpisode,
  spotifyTrack,
  summaryOf,
  tokenFor,
  type ApiReply,
  type MemoryTable,
  type SpotifyApi,
} from "./listening-kit";

const NOW = Date.parse("2026-12-17T06:00:00.000Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const person = (letter: string) => `${letter.repeat(8)}-${letter.repeat(4)}-4${letter.repeat(3)}-8${letter.repeat(3)}-${letter.repeat(12)}`;
const ANN = person("a"); // has saved plays, and new ones
const BEA = person("b"); // nothing saved yet
const CAL = person("c"); // Spotify refuses the connection's refresh
const DEE = person("d"); // quota used up
const EVE = person("e"); // rate limited
const FAY = person("f"); // Spotify's 500
const GUS = person("9"); // Spotify refuses the person's token (401)

let api: SpotifyApi;
let connections: ConnectionsTable;
let plays: MemoryTable;
let syncs: MemoryTable;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  switchOn();
  api = fakeSpotifyApi();
  connections = connectionsTable();
  plays = memoryTable("spotify_plays", { key: ["user_id", "played_at"] });
  syncs = memoryTable("spotify_play_syncs", { autoId: true });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

const saved = (userId: string, id: string, playedAgo: number): Row => ({
  user_id: userId,
  played_at: ago(playedAgo),
  spotify_track_id: id,
  track: summaryOf(id),
});

// Who a request was made as, from its token.
const whoseToken = (token: string | null) => [ANN, BEA, CAL, DEE, EVE, FAY, GUS].find((id) => tokenFor(id) === token) ?? null;

// Seven connections, each answered differently by Spotify.
function everyone() {
  for (const id of [ANN, BEA, DEE, EVE, FAY, GUS]) connections.rows.push(connectionRow(id, NOW));
  connections.rows.push(connectionRow(CAL, NOW, { left: 0 }));
  api.reply.token = () => reply(400, { error: "invalid_grant", error_description: "Refresh token revoked" });
  plays.rows.push(saved(ANN, "Old1", 3 * HOUR), saved(ANN, "Old2", 2 * HOUR));
  const replies: Record<string, ApiReply> = {
    [ANN]: recentlyPlayed([
      { track: spotifyTrack("New1"), playedAt: ago(10 * MINUTE) },
      { track: spotifyEpisode("Ep1"), playedAt: ago(20 * MINUTE) },
      { track: spotifyTrack("New2", { explicit: true }), playedAt: ago(30 * MINUTE) },
      { track: localFile("Demo"), playedAt: ago(40 * MINUTE) },
      // Already saved: ignored.
      { track: spotifyTrack("Old2"), playedAt: ago(2 * HOUR) },
    ]),
    [BEA]: recentlyPlayed([{ track: spotifyTrack("Bea1"), playedAt: ago(5 * MINUTE) }]),
    [DEE]: QUOTA,
    [EVE]: RATE_LIMITED,
    [FAY]: SERVER_ERROR,
    [GUS]: UNAUTHORISED,
  };
  api.reply.recent = (request) => replies[whoseToken(request.token) ?? ""] ?? "network";
}

const playsOf = (userId: string) =>
  plays.rows
    .filter((row) => row.user_id === userId)
    .map((row) => ({ at: Date.parse(String(row.played_at)), id: row.spotify_track_id }))
    .sort((a, b) => a.at - b.at);

describe("savePlaysForEveryone", () => {
  it("says how many connections it checked, how many new plays it saved, and how many people failed per reason", async () => {
    everyone();
    expect(await savePlaysForEveryone()).toEqual({
      people: 7,
      saved: 3,
      failures: { expired: 2, quota: 1, "rate-limited": 1, error: 1 },
    });
  });

  it("asks Spotify once per connection that can give a token, each with that person's own token and never Radia's keys", async () => {
    everyone();
    await savePlaysForEveryone();
    const asked = api.to("recent").map((request) => whoseToken(request.token));
    expect([...asked].sort()).toEqual([ANN, BEA, DEE, EVE, FAY, GUS].sort());
    for (const request of api.to("recent")) {
      expect(request.method).toBe("GET");
      expect(request.url.searchParams.get("limit")).toBe("50");
    }
    // The only token request is the refresh of Cal's connection (refused).
    expect(api.to("token").length).toBeLessThanOrEqual(1);
    expect(api.apiCalls().every((request) => request.token !== null && whoseToken(request.token) !== null)).toBe(true);
  });

  it("asks only for plays after the newest one already saved for that person, and for everything for someone with none", async () => {
    everyone();
    await savePlaysForEveryone();
    const newest = NOW - 2 * HOUR;
    const annRequest = api.to("recent").find((request) => whoseToken(request.token) === ANN);
    const beaRequest = api.to("recent").find((request) => whoseToken(request.token) === BEA);
    expect([String(newest), String(newest + 1)]).toContain(annRequest?.url.searchParams.get("after"));
    expect(beaRequest?.url.searchParams.has("after")).toBe(false);
  });

  it("saves each new song played, once, with its Spotify track ID, and leaves out episodes and local files", async () => {
    everyone();
    await savePlaysForEveryone();
    expect(playsOf(ANN)).toEqual([
      { at: NOW - 3 * HOUR, id: "Old1" },
      { at: NOW - 2 * HOUR, id: "Old2" },
      { at: NOW - 30 * MINUTE, id: "New2" },
      { at: NOW - 10 * MINUTE, id: "New1" },
    ]);
    expect(playsOf(BEA)).toEqual([{ at: NOW - 5 * MINUTE, id: "Bea1" }]);
    for (const id of [CAL, DEE, EVE, FAY, GUS]) expect(playsOf(id), id).toEqual([]);
  });

  it("saves each play with the song's title, artists, album, small cover and explicit mark", async () => {
    everyone();
    await savePlaysForEveryone();
    const stored = plays.rows.find((row) => row.spotify_track_id === "New2");
    const { id: _id, ...summary } = summaryOf("New2", { explicit: true });
    void _id;
    expect(stored?.track).toMatchObject(summary);
    expect(JSON.stringify(stored?.track ?? {}).length).toBeLessThanOrEqual(2048);
  });

  it("ignores plays that are already saved, so a second run saves nothing new", async () => {
    everyone();
    await savePlaysForEveryone();
    const after = plays.rows.length;
    const again = await savePlaysForEveryone();
    // Cal's connection went in the first run.
    expect(again).toMatchObject({ people: 6, saved: 0 });
    expect(plays.rows.length).toBe(after);
    expect(after).toBe(5);
  });

  it("removes a connection Spotify no longer accepts, as today, and carries on with the others", async () => {
    everyone();
    await savePlaysForEveryone();
    expect(connections.rowFor(CAL)).toBeUndefined();
    expect(playsOf(BEA)).toHaveLength(1);
  });

  it("records one run row with the connections checked, the new plays saved and the failures by reason", async () => {
    everyone();
    await savePlaysForEveryone();
    expect(syncs.rows).toHaveLength(1);
    expect(syncs.rows[0]).toMatchObject({ people: 7, plays_saved: 3, expired: 2, quota: 1, rate_limited: 1, errors: 1 });
  });

  it("records a run with nothing to do when nobody is connected", async () => {
    expect(await savePlaysForEveryone()).toEqual({
      people: 0,
      saved: 0,
      failures: { expired: 0, quota: 0, "rate-limited": 0, error: 0 },
    });
    expect(api.apiCalls()).toEqual([]);
    expect(syncs.rows).toHaveLength(1);
    expect(syncs.rows[0]).toMatchObject({ people: 0, plays_saved: 0, expired: 0, quota: 0, rate_limited: 0, errors: 0 });
  });

  it("does nothing when the switch is off: no Spotify, no plays and no run row", async () => {
    everyone();
    const before = plays.rows.length;
    switchOff();
    await savePlaysForEveryone();
    expect(api.sent).toEqual([]);
    expect(plays.writes).toEqual([]);
    expect(plays.rows).toHaveLength(before);
    expect(syncs.writes).toEqual([]);
    // Compare with it on, so this can't pass by doing nothing at all.
    switchOn();
    await savePlaysForEveryone();
    expect(syncs.rows).toHaveLength(1);
  });
});
