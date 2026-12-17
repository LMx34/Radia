// Getting songs for a person (src/features/spotify/lookups.ts): with their
// own Spotify token when they're connected (and the switch is on), otherwise
// with Radia's keys; never falling back to Radia's keys when their
// connection or Spotify fails; and one server timing per lookup, after the
// answer, naming the source and the reason for a failure (user, app,
// user-expired, user-quota, user-rate-limited, user-error, app-quota,
// app-rate-limited, app-error).
//
// The catalogue (Spotify's Web API) is swapped for spies; the music service,
// the Spotify connection (session.ts) and startServerTiming are the real ones,
// with the fake Supabase, an in-memory spotify_connections table and a
// stand-in for Spotify's token endpoint.
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSongFor, lookupDetail, searchSongsFor } from "@/features/spotify/lookups";
import { sealToken } from "@/features/spotify/crypto";
import { SpotifyError } from "@/lib/music/providers/spotify";
import { SongDetails } from "@/lib/music/schema";
import { MusicError, type CatalogueSong } from "@/lib/music/service";
import { fake } from "../support/fake-supabase";
import { runAfter } from "../support/next";
import { testUser } from "../support/user";
import {
  TOKEN_KEY,
  connectionsTable,
  fakeSpotify,
  json,
  switchOff,
  switchOn,
  watchLogs,
  type ConnectionsTable,
  type Row,
  type SpotifyStandIn,
} from "./kit";

const catalogue = vi.hoisted(() => ({ search: vi.fn(), getSong: vi.fn() }));
vi.mock("@/lib/music/providers/spotify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/providers/spotify")>()),
  spotifyCatalogue: catalogue,
}));
const sources = vi.hoisted(() => ({ itunes: vi.fn(), deezer: vi.fn() }));
vi.mock("@/lib/music/providers/itunes", () => ({ itunesSource: { name: "itunes", find: sources.itunes } }));
vi.mock("@/lib/music/providers/deezer", () => ({ deezerSource: { name: "deezer", find: sources.deezer } }));

// What a promise rejected with, or undefined if it didn't reject.
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error;
  }
}

const NOW = Date.parse("2026-12-17T03:00:00.000Z");
const SECOND = 1000;
const TRACK_ID = "3n3Ppam7vgaVa1iaRUc9Lp";
const ITUNES = "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/brightside.m4a";

const song: CatalogueSong = {
  id: TRACK_ID,
  title: "Mr. Brightside",
  artists: ["The Killers"],
  album: "Hot Fuss",
  durationMs: 222_973,
  isrc: "USIR20400274",
  cover: { large: "https://i.scdn.co/image/large", small: "https://i.scdn.co/image/small" },
  spotifyUrl: `https://open.spotify.com/track/${TRACK_ID}`,
  explicit: false,
};

const SUMMARY = {
  id: TRACK_ID,
  title: "Mr. Brightside",
  artists: "The Killers",
  album: "Hot Fuss",
  coverSmallUrl: "https://i.scdn.co/image/small",
  explicit: false,
};

let spotify: SpotifyStandIn;
let table: ConnectionsTable;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  seen = 0;
  switchOn();
  spotify = fakeSpotify();
  table = connectionsTable();
  catalogue.search.mockImplementation(async () => [song]);
  catalogue.getSong.mockImplementation(async () => song);
  sources.itunes.mockImplementation(async () => null);
  sources.deezer.mockImplementation(async () => null);
});

afterEach(() => {
  vi.useRealTimers();
});

function connection(userId: string, left: number, changes: Row = {}, key = TOKEN_KEY): Row {
  return {
    user_id: userId,
    spotify_user_id: `spotify-${userId.slice(0, 4)}`,
    spotify_display_name: "Someone on Spotify",
    scopes: ["user-top-read"],
    access_token: sealToken("ACCESS-STORED", key),
    refresh_token: sealToken("REFRESH-STORED", key),
    access_expires_at: new Date(NOW + left).toISOString(),
    authorised_at: new Date(NOW - 30 * 24 * 60 * 60 * SECOND).toISOString(),
    updated_at: new Date(NOW - 60 * 60 * SECOND).toISOString(),
    ...changes,
  };
}

const connected = () => table.rows.push(connection(testUser.id, 10 * 60 * SECOND));

const quietly = () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
};

type TimingEvent = { kind: string; ms: number; ok: boolean; detail: string | null };

// The record_timings calls already looked at by timings().
let seen = 0;

// Every timing recorded since the last look, once the after() work has run.
async function timings(): Promise<TimingEvent[]> {
  await runAfter();
  const calls = fake().callsFor("rpc:record_timings");
  const fresh = calls.slice(seen);
  seen = calls.length;
  return fresh.flatMap((call) => (call.args[0] as { p_events: TimingEvent[] }).p_events);
}

// The kind, ok and detail of every timing recorded.
async function recorded() {
  return (await timings()).map(({ kind, ok, detail }) => ({ kind, ok, detail }));
}

// The token the catalogue was given on each call.
const searchTokens = () => catalogue.search.mock.calls.map((call) => call[1]);
const lookupTokens = () => catalogue.getSong.mock.calls.map((call) => call[1]);

const unauthorised = () => new SpotifyError("Spotify search failed", 401, { error: { status: 401, message: "The access token expired" } });
const quota = () => new SpotifyError("Spotify search failed", 429, { error: { status: 429, reason: "QUOTA_EXCEEDED" } });
const rateLimited = () => new SpotifyError("Spotify search failed", 429, { error: { status: 429, message: "API rate limit exceeded" } });

// Spotify's failures with the person's token, and the detail each records.
const USER_FAILURES: [string, () => unknown, string, string][] = [
  ["401", unauthorised, "expired", "user-expired"],
  ["429 QUOTA_EXCEEDED", quota, "quota", "user-quota"],
  ["429", rateLimited, "rate-limited", "user-rate-limited"],
  ["403", () => new SpotifyError("Spotify search failed", 403, {}), "error", "user-error"],
  ["500", () => new SpotifyError("Spotify search failed", 500, {}), "error", "user-error"],
  ["503", () => new SpotifyError("Spotify search failed", 503, "unavailable"), "error", "user-error"],
  ["a network error", () => new TypeError("fetch failed"), "error", "user-error"],
];

// The same failures with Radia's keys (401 isn't the person's to expire).
const APP_FAILURES: [string, () => unknown, string, string][] = [
  ["429 QUOTA_EXCEEDED", quota, "quota", "app-quota"],
  ["429", rateLimited, "rate-limited", "app-rate-limited"],
  ["500", () => new SpotifyError("Spotify search failed", 500, {}), "error", "app-error"],
  ["a network error", () => new TypeError("fetch failed"), "error", "app-error"],
];

describe("lookupDetail", () => {
  it("names the source on success", () => {
    expect(lookupDetail("user", null)).toBe("user");
    expect(lookupDetail("app", null)).toBe("app");
  });

  it("names the source and the reason on failure", () => {
    expect(lookupDetail("user", "expired")).toBe("user-expired");
    expect(lookupDetail("user", "quota")).toBe("user-quota");
    expect(lookupDetail("user", "rate-limited")).toBe("user-rate-limited");
    expect(lookupDetail("user", "error")).toBe("user-error");
    expect(lookupDetail("app", "quota")).toBe("app-quota");
    expect(lookupDetail("app", "rate-limited")).toBe("app-rate-limited");
    expect(lookupDetail("app", "error")).toBe("app-error");
  });

  it("gives only details record_timings accepts", () => {
    const all = [
      lookupDetail("user", null),
      lookupDetail("app", null),
      ...(["expired", "quota", "rate-limited", "error"] as const).flatMap((reason) => [lookupDetail("user", reason), lookupDetail("app", reason)]),
    ];
    expect(all.every((detail) => /^[a-z0-9-]{1,32}$/.test(detail))).toBe(true);
  });
});

describe("searchSongsFor: which keys", () => {
  it("uses Radia's keys when the switch is off, even for someone with a connection", async () => {
    switchOff();
    connected();
    expect(await searchSongsFor(testUser.id, "killers")).toEqual([SUMMARY]);
    expect(searchTokens()).toEqual([undefined]);
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: true, detail: "app" }]);
    expect(spotify.sent).toEqual([]);
  });

  it("uses Radia's keys when a setting is missing", async () => {
    switchOn({ SPOTIFY_TOKEN_KEY: undefined });
    connected();
    expect(await searchSongsFor(testUser.id, "killers")).toEqual([SUMMARY]);
    expect(searchTokens()).toEqual([undefined]);
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: true, detail: "app" }]);
  });

  it("uses Radia's keys for someone with no connection", async () => {
    table.rows.push(connection("22222222-2222-4222-8222-222222222222", 10 * 60 * SECOND));
    expect(await searchSongsFor(testUser.id, "killers")).toEqual([SUMMARY]);
    expect(searchTokens()).toEqual([undefined]);
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: true, detail: "app" }]);
  });

  it("uses the person's own token when they're connected, without refreshing a valid one", async () => {
    connected();
    expect(await searchSongsFor(testUser.id, "killers")).toEqual([SUMMARY]);
    expect(catalogue.search.mock.calls).toEqual([["killers", "ACCESS-STORED"]]);
    expect(spotify.tokenCalls()).toEqual([]);
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: true, detail: "user" }]);
  });

  it("uses a refreshed token when the stored one is about to run out", async () => {
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(200, { access_token: "ACCESS-REFRESHED", token_type: "Bearer", expires_in: 3600 }));
    expect(await searchSongsFor(testUser.id, "killers")).toEqual([SUMMARY]);
    expect(searchTokens()).toEqual(["ACCESS-REFRESHED"]);
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: true, detail: "user" }]);
  });
});

describe("searchSongsFor: when the person's connection can't give a token", () => {
  it("fails as expired on invalid_grant, without asking Spotify with Radia's keys, and removes the connection", async () => {
    quietly();
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(400, { error: "invalid_grant" }));
    const thrown = await rejection(searchSongsFor(testUser.id, "killers"));
    expect(thrown).toBeInstanceOf(MusicError);
    expect((thrown as MusicError | undefined)?.reason).toBe("expired");
    expect(catalogue.search).not.toHaveBeenCalled();
    expect(table.rowFor(testUser.id)).toBeUndefined();
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: false, detail: "user-expired" }]);
  });

  it("uses Radia's keys on the next search, once the connection has gone", async () => {
    quietly();
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(400, { error: "invalid_grant" }));
    expect(await rejection(searchSongsFor(testUser.id, "killers"))).toBeInstanceOf(MusicError);
    expect(await searchSongsFor(testUser.id, "killers")).toEqual([SUMMARY]);
    expect(searchTokens()).toEqual([undefined]);
    expect(await recorded()).toEqual([
      { kind: "song-search-server", ok: false, detail: "user-expired" },
      { kind: "song-search-server", ok: true, detail: "app" },
    ]);
  });

  it("fails as expired when the tokens can't be decrypted", async () => {
    quietly();
    // Sealed with another key, as after SPOTIFY_TOKEN_KEY changes.
    table.rows.push(connection(testUser.id, 10 * 60 * SECOND, {}, randomBytes(32).toString("base64")));
    const thrown = await rejection(searchSongsFor(testUser.id, "killers"));
    expect((thrown as MusicError | undefined)?.reason).toBe("expired");
    expect(thrown).toBeInstanceOf(MusicError);
    expect(catalogue.search).not.toHaveBeenCalled();
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: false, detail: "user-expired" }]);
  });

  it("fails as error when the refresh fails any other way, keeping the connection and never using Radia's keys", async () => {
    quietly();
    for (const [label, reply] of [
      ["network", "network" as const],
      ["429", json(429, { error: "rate_limited" })],
      ["500", json(500, {})],
    ] as const) {
      const row = connection(testUser.id, 0);
      table.rows.length = 0;
      table.rows.push({ ...row });
      spotify.token(reply);
      const thrown = await rejection(searchSongsFor(testUser.id, "killers"));
      expect(thrown, label).toBeInstanceOf(MusicError);
      expect((thrown as MusicError | undefined)?.reason, label).toBe("error");
      expect(table.rowFor(testUser.id), label).toEqual(row);
      expect(await recorded(), label).toEqual([{ kind: "song-search-server", ok: false, detail: "user-error" }]);
    }
    expect(catalogue.search).not.toHaveBeenCalled();
  });
});

describe("searchSongsFor: when Spotify fails", () => {
  it("fails with the person's token without retrying with Radia's keys, and records why", async () => {
    quietly();
    for (const [label, failure, reason, detail] of USER_FAILURES) {
      catalogue.search.mockReset();
      catalogue.search.mockImplementation(async () => {
        throw failure();
      });
      table.rows.length = 0;
      connected();
      const thrown = await rejection(searchSongsFor(testUser.id, "killers"));
      expect(thrown, label).toBeInstanceOf(MusicError);
      expect((thrown as MusicError | undefined)?.reason, label).toBe(reason);
      expect(searchTokens(), label).toEqual(["ACCESS-STORED"]);
      expect(await recorded(), label).toEqual([{ kind: "song-search-server", ok: false, detail }]);
    }
  });

  it("keeps the connection when Spotify answers 401 to the person's token", async () => {
    quietly();
    catalogue.search.mockImplementation(async () => {
      throw unauthorised();
    });
    const row = connection(testUser.id, 10 * 60 * SECOND);
    table.rows.push({ ...row });
    expect(await rejection(searchSongsFor(testUser.id, "killers"))).toBeInstanceOf(MusicError);
    expect(table.rowFor(testUser.id)).toEqual(row);
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: false, detail: "user-expired" }]);
  });

  it("fails with Radia's keys and records why", async () => {
    quietly();
    for (const [label, failure, reason, detail] of APP_FAILURES) {
      catalogue.search.mockReset();
      catalogue.search.mockImplementation(async () => {
        throw failure();
      });
      const thrown = await rejection(searchSongsFor(testUser.id, "killers"));
      expect(thrown, label).toBeInstanceOf(MusicError);
      expect((thrown as MusicError | undefined)?.reason, label).toBe(reason);
      expect(searchTokens(), label).toEqual([undefined]);
      expect(await recorded(), label).toEqual([{ kind: "song-search-server", ok: false, detail }]);
    }
  });
});

describe("searchSongsFor: recording", () => {
  it("records only after the answer has gone, with how long it took", async () => {
    connected();
    expect(await searchSongsFor(testUser.id, "killers")).toEqual([SUMMARY]);
    expect(fake().wasCalled("rpc:record_timings")).toBe(false);
    const [event, ...rest] = await timings();
    expect(rest).toEqual([]);
    expect(event).toEqual({ kind: "song-search-server", ms: expect.any(Number), ok: true, detail: "user" });
    expect(Number.isInteger(event?.ms) && (event?.ms ?? -1) >= 0).toBe(true);
  });

  it("gives the same answer when record_timings refuses (54000) or fails", async () => {
    quietly();
    connected();
    fake().answer("rpc:record_timings", { error: { code: "54000", message: "too many timings" } });
    expect(await searchSongsFor(testUser.id, "killers")).toEqual([SUMMARY]);
    await runAfter();
    fake().answer("rpc:record_timings", { error: { code: "XX000", message: "down" } });
    expect(await searchSongsFor(testUser.id, "killers")).toEqual([SUMMARY]);
    await runAfter();
    expect(fake().callsFor("rpc:record_timings")).toHaveLength(2);
  });

  it("records one timing for each of two searches at once", async () => {
    connected();
    const answers = await Promise.all([searchSongsFor(testUser.id, "killers"), searchSongsFor(testUser.id, "brightside")]);
    expect(answers).toEqual([[SUMMARY], [SUMMARY]]);
    expect(await recorded()).toEqual([
      { kind: "song-search-server", ok: true, detail: "user" },
      { kind: "song-search-server", ok: true, detail: "user" },
    ]);
  });

  it("never puts a token or the search in the logs or the timing", async () => {
    const logs = watchLogs();
    table.rows.push(connection(testUser.id, 10 * 60 * SECOND));
    catalogue.search.mockImplementation(async () => {
      throw unauthorised();
    });
    expect(await rejection(searchSongsFor(testUser.id, "killers"))).toBeInstanceOf(MusicError);
    table.rows.length = 0;
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(500, {}));
    expect(await rejection(searchSongsFor(testUser.id, "killers"))).toBeInstanceOf(MusicError);
    const events = await timings();
    expect(events.map((event) => event.detail)).toEqual(["user-expired", "user-error"]);
    for (const secret of ["ACCESS-STORED", "REFRESH-STORED", TOKEN_KEY]) {
      expect(logs.text(), secret).not.toContain(secret);
      expect(JSON.stringify(events), secret).not.toContain(secret);
    }
    expect(JSON.stringify(events)).not.toContain("killers");
  });
});

describe("getSongFor", () => {
  it("looks the song up with the person's own token, and records song-lookup-server as user", async () => {
    connected();
    const details = await getSongFor(testUser.id, TRACK_ID);
    expect(details?.spotifyId).toBe(TRACK_ID);
    expect(details?.title).toBe("Mr. Brightside");
    expect(catalogue.getSong.mock.calls).toEqual([[TRACK_ID, "ACCESS-STORED"]]);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: true, detail: "user" }]);
  });

  it("uses Radia's keys when the switch is off or there's no connection, and records app", async () => {
    switchOff();
    connected();
    expect((await getSongFor(testUser.id, TRACK_ID))?.spotifyId).toBe(TRACK_ID);
    switchOn();
    table.rows.length = 0;
    expect((await getSongFor(testUser.id, TRACK_ID))?.spotifyId).toBe(TRACK_ID);
    expect(lookupTokens()).toEqual([undefined, undefined]);
    expect(await recorded()).toEqual([
      { kind: "song-lookup-server", ok: true, detail: "app" },
      { kind: "song-lookup-server", ok: true, detail: "app" },
    ]);
  });

  it("gives null for a song Spotify doesn't have, as a success", async () => {
    connected();
    catalogue.getSong.mockImplementation(async () => null);
    expect(await getSongFor(testUser.id, "Missing123")).toBeNull();
    expect(lookupTokens()).toEqual(["ACCESS-STORED"]);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: true, detail: "user" }]);
  });

  it("passes the previous details on, so their previews are kept", async () => {
    connected();
    const previous = SongDetails.create({
      spotifyId: TRACK_ID,
      title: song.title,
      artists: song.artists,
      album: song.album,
      durationMs: song.durationMs,
      isrc: song.isrc,
      cover: song.cover,
      links: { spotify: song.spotifyUrl, appleMusic: null, deezer: null },
      previews: { itunes: ITUNES, deezerId: null },
      explicit: false,
    });
    const details = await getSongFor(testUser.id, TRACK_ID, { previous });
    expect(details?.previews.itunes).toBe(ITUNES);
    expect(sources.itunes).not.toHaveBeenCalled();
    expect(lookupTokens()).toEqual(["ACCESS-STORED"]);
  });

  it("fails as expired when the connection's refresh gets invalid_grant, without using Radia's keys", async () => {
    quietly();
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(400, { error: "invalid_grant" }));
    const thrown = await rejection(getSongFor(testUser.id, TRACK_ID));
    expect(thrown).toBeInstanceOf(MusicError);
    expect((thrown as MusicError | undefined)?.reason).toBe("expired");
    expect(catalogue.getSong).not.toHaveBeenCalled();
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: false, detail: "user-expired" }]);
  });

  it("fails with the person's token without retrying with Radia's keys, and records why", async () => {
    quietly();
    for (const [label, failure, reason, detail] of USER_FAILURES) {
      catalogue.getSong.mockReset();
      catalogue.getSong.mockImplementation(async () => {
        throw failure();
      });
      table.rows.length = 0;
      connected();
      const thrown = await rejection(getSongFor(testUser.id, TRACK_ID));
      expect(thrown, label).toBeInstanceOf(MusicError);
      expect((thrown as MusicError | undefined)?.reason, label).toBe(reason);
      expect(lookupTokens(), label).toEqual(["ACCESS-STORED"]);
      expect(await recorded(), label).toEqual([{ kind: "song-lookup-server", ok: false, detail }]);
    }
  });

  it("fails with Radia's keys and records why", async () => {
    quietly();
    for (const [label, failure, reason, detail] of APP_FAILURES) {
      catalogue.getSong.mockReset();
      catalogue.getSong.mockImplementation(async () => {
        throw failure();
      });
      const thrown = await rejection(getSongFor(testUser.id, TRACK_ID));
      expect((thrown as MusicError | undefined)?.reason, label).toBe(reason);
      expect(await recorded(), label).toEqual([{ kind: "song-lookup-server", ok: false, detail }]);
    }
  });

  it("records only after the answer has gone", async () => {
    connected();
    expect((await getSongFor(testUser.id, TRACK_ID))?.spotifyId).toBe(TRACK_ID);
    expect(fake().wasCalled("rpc:record_timings")).toBe(false);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: true, detail: "user" }]);
  });
});
