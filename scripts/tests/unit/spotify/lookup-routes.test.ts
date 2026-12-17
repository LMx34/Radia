// The picker's search (GET /api/search), saving a pick (savePick) and
// answering the Midweek Mix (submitMixAnswer) with a person's own Spotify
// connection: their token is used when they're connected, failures give
// today's messages with no retry using Radia's keys, nothing is half-saved,
// and each lookup records its timing (song-search-server for search,
// song-lookup-server for saving) with the source and any reason.
//
// The catalogue (Spotify's Web API) is swapped for spies; everything between
// it and the route or action is real, with the fake Supabase, an in-memory
// spotify_connections table and a stand-in for Spotify's token endpoint.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as searchSongs } from "@/app/api/search/route";
import { savePick } from "@/features/pick/actions";
import { submitMixAnswer } from "@/features/mix/actions";
import { sealToken } from "@/features/spotify/crypto";
import { SpotifyError } from "@/lib/music/providers/spotify";
import type { CatalogueSong } from "@/lib/music/service";
import { fake } from "../support/fake-supabase";
import { runAfter } from "../support/next";
import { signIn, signOut, testUser } from "../support/user";
import {
  TOKEN_KEY,
  connectionsTable,
  fakeSpotify,
  json,
  switchOff,
  switchOn,
  type ConnectionsTable,
  type Row,
  type SpotifyStandIn,
} from "./kit";

const catalogue = vi.hoisted(() => ({ search: vi.fn(), getSong: vi.fn() }));
vi.mock("@/lib/music/providers/spotify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/providers/spotify")>()),
  spotifyCatalogue: catalogue,
}));
const helpers = vi.hoisted(() => ({ itunes: vi.fn(), deezer: vi.fn(), findAlbumColour: vi.fn() }));
vi.mock("@/lib/music/providers/itunes", () => ({ itunesSource: { name: "itunes", find: helpers.itunes } }));
vi.mock("@/lib/music/providers/deezer", () => ({ deezerSource: { name: "deezer", find: helpers.deezer } }));
vi.mock("@/features/pick/album-art", () => ({ findAlbumColour: helpers.findAlbumColour }));

const PREVIOUS_REVEAL = Date.parse("2026-12-13T03:00:00Z");
const NEXT_REVEAL = Date.parse("2026-12-20T03:00:00Z");
vi.mock("@/features/reveal/times", () => ({
  getRevealTimes: async () => ({ now: NEXT_REVEAL - 3_600_000, previous: PREVIOUS_REVEAL, next: NEXT_REVEAL, testEveryMinutes: null }),
}));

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
const PROMPT_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const SEARCH_FAILED = "Search isn’t working right now. Please try again.";
const LOOKUP_FAILED = "Spotify isn’t responding right now. Please try again.";
const NOT_FOUND = "We couldn’t find that song on Spotify. Please choose another.";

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
let seen = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  seen = 0;
  switchOn();
  spotify = fakeSpotify();
  table = connectionsTable();
  catalogue.search.mockImplementation(async () => [song]);
  catalogue.getSong.mockImplementation(async () => song);
  helpers.itunes.mockImplementation(async () => null);
  helpers.deezer.mockImplementation(async () => null);
  helpers.findAlbumColour.mockResolvedValue("#3a86ff");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

function connection(userId: string, left: number, changes: Row = {}): Row {
  return {
    user_id: userId,
    spotify_user_id: `spotify-${userId.slice(0, 4)}`,
    spotify_display_name: "Someone on Spotify",
    scopes: ["user-top-read"],
    access_token: sealToken("ACCESS-STORED", TOKEN_KEY),
    refresh_token: sealToken("REFRESH-STORED", TOKEN_KEY),
    access_expires_at: new Date(NOW + left).toISOString(),
    authorised_at: new Date(NOW - 30 * 24 * 60 * 60 * SECOND).toISOString(),
    updated_at: new Date(NOW - 60 * 60 * SECOND).toISOString(),
    ...changes,
  };
}

const connected = () => table.rows.push(connection(testUser.id, 10 * 60 * SECOND));

// A connection whose refresh Spotify refuses with invalid_grant.
function connectedButRevoked() {
  table.rows.push(connection(testUser.id, 0));
  spotify.token(json(400, { error: "invalid_grant" }));
}

type TimingEvent = { kind: string; ms: number; ok: boolean; detail: string | null };

// The kind, ok and detail of every timing recorded since the last look.
async function recorded() {
  await runAfter();
  const calls = fake().callsFor("rpc:record_timings");
  const fresh = calls.slice(seen);
  seen = calls.length;
  return fresh
    .flatMap((call) => (call.args[0] as { p_events: TimingEvent[] }).p_events)
    .map(({ kind, ok, detail }) => ({ kind, ok, detail }));
}

const searchTokens = () => catalogue.search.mock.calls.map((call) => call[1]);
const lookupTokens = () => catalogue.getSong.mock.calls.map((call) => call[1]);

const get = (path: string) => new NextRequest(`https://radia.test${path}`);

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const pick = (values: Record<string, string> = {}) => savePick({}, form({ trackId: TRACK_ID, caption: "", ...values }));
// What savePick gave back, or what it threw (a redirect once it has saved).
const pickOutcome = (values: Record<string, string> = {}) => pick(values).catch((thrown: unknown) => thrown);
const answer = (values: Record<string, string> = {}) =>
  submitMixAnswer({}, form({ promptId: PROMPT_ID, trackId: TRACK_ID, caption: "", ...values }));

const pickSaved = () => fake().wasCalled("table:picks") && fake().callsFor("table:picks").some((call) => call.method === "upsert");
const answerSaved = () => fake().callsFor("table:mix_answers").some((call) => ["insert", "upsert", "update"].includes(call.method));

describe("GET /api/search", () => {
  it("searches with the person's own token when they're connected, and records user", async () => {
    connected();
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ tracks: [SUMMARY] });
    expect(catalogue.search.mock.calls).toEqual([["killers", "ACCESS-STORED"]]);
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: true, detail: "user" }]);
  });

  it("searches with Radia's keys when the switch is off, as today, and records app", async () => {
    switchOff();
    connected();
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(await response.json()).toEqual({ tracks: [SUMMARY] });
    expect(response.headers.get("cache-control")).toBe("private, max-age=300");
    expect(searchTokens()).toEqual([undefined]);
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: true, detail: "app" }]);
  });

  it("searches with Radia's keys for someone not connected, and records app", async () => {
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(await response.json()).toEqual({ tracks: [SUMMARY] });
    expect(searchTokens()).toEqual([undefined]);
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: true, detail: "app" }]);
  });

  it("answers 502 with today's message when the connection can't give a token, without using Radia's keys", async () => {
    connectedButRevoked();
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: SEARCH_FAILED });
    expect(catalogue.search).not.toHaveBeenCalled();
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: false, detail: "user-expired" }]);
  });

  it("answers 502 when Spotify refuses the person's token, asking only once and never with Radia's keys", async () => {
    connected();
    catalogue.search.mockImplementation(async () => {
      throw new SpotifyError("Spotify search failed", 401, { error: { status: 401 } });
    });
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: SEARCH_FAILED });
    expect(response.headers.get("cache-control") ?? "").not.toMatch(/max-age/);
    expect(searchTokens()).toEqual(["ACCESS-STORED"]);
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: false, detail: "user-expired" }]);
  });

  it("records a quota error with the person's token as user-quota", async () => {
    connected();
    catalogue.search.mockImplementation(async () => {
      throw new SpotifyError("Spotify search failed", 429, { error: { status: 429, reason: "QUOTA_EXCEEDED" } });
    });
    expect((await searchSongs(get("/api/search?q=killers"))).status).toBe(502);
    expect(searchTokens()).toEqual(["ACCESS-STORED"]);
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: false, detail: "user-quota" }]);
  });

  it("records nothing and asks nobody for a logged-out visitor or a search too short to run", async () => {
    connected();
    signOut();
    expect((await searchSongs(get("/api/search?q=killers"))).status).toBe(401);
    signIn();
    expect(await (await searchSongs(get("/api/search?q=k"))).json()).toEqual({ tracks: [] });
    expect(catalogue.search).not.toHaveBeenCalled();
    expect(spotify.sent).toEqual([]);
    expect(await recorded()).toEqual([]);
    // ...while a search that runs is recorded.
    await searchSongs(get("/api/search?q=killers"));
    expect(await recorded()).toEqual([{ kind: "song-search-server", ok: true, detail: "user" }]);
  });
});

describe("savePick", () => {
  it("looks the song up with the person's own token, saves it, and records song-lookup-server as user", async () => {
    connected();
    expect(await rejection(pick())).toEqual(expect.objectContaining({ url: "/" }));
    expect(catalogue.getSong.mock.calls).toEqual([[TRACK_ID, "ACCESS-STORED"]]);
    expect(pickSaved()).toBe(true);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: true, detail: "user" }]);
  });

  it("uses Radia's keys when the switch is off, and records app", async () => {
    switchOff();
    connected();
    expect(await rejection(pick())).toEqual(expect.objectContaining({ url: "/" }));
    expect(lookupTokens()).toEqual([undefined]);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: true, detail: "app" }]);
  });

  it("gives today's message and saves nothing when the connection can't give a token", async () => {
    connectedButRevoked();
    expect(await pickOutcome()).toEqual({ error: LOOKUP_FAILED });
    expect(catalogue.getSong).not.toHaveBeenCalled();
    expect(pickSaved()).toBe(false);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: false, detail: "user-expired" }]);
  });

  it("gives today's message and saves nothing when Spotify fails the person's token, with no retry", async () => {
    connected();
    catalogue.getSong.mockImplementation(async () => {
      throw new SpotifyError("Spotify song lookup failed", 429, { error: { status: 429, reason: "QUOTA_EXCEEDED" } });
    });
    expect(await pickOutcome()).toEqual({ error: LOOKUP_FAILED });
    expect(lookupTokens()).toEqual(["ACCESS-STORED"]);
    expect(pickSaved()).toBe(false);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: false, detail: "user-quota" }]);
  });

  it("says the song can't be found when Spotify has no such song, which isn't a failure", async () => {
    connected();
    catalogue.getSong.mockImplementation(async () => null);
    expect(await pickOutcome()).toEqual({ error: NOT_FOUND });
    expect(pickSaved()).toBe(false);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: true, detail: "user" }]);
  });

  it("records nothing for a caption that's too long, which is refused before any lookup", async () => {
    connected();
    expect(await pickOutcome({ caption: "a".repeat(151) })).toEqual({ error: "Please keep your caption to 150 characters or fewer." });
    expect(catalogue.getSong).not.toHaveBeenCalled();
    expect(await recorded()).toEqual([]);
    // ...while a save that looks the song up is recorded.
    expect(await rejection(pick())).toEqual(expect.objectContaining({ url: "/" }));
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: true, detail: "user" }]);
  });
});

describe("submitMixAnswer", () => {
  it("looks the song up with the person's own token, saves the answer, and records song-lookup-server as user", async () => {
    connected();
    expect(await answer()).toEqual({ saved: true });
    expect(catalogue.getSong.mock.calls).toEqual([[TRACK_ID, "ACCESS-STORED"]]);
    expect(answerSaved()).toBe(true);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: true, detail: "user" }]);
  });

  it("uses Radia's keys for someone not connected, and records app", async () => {
    expect(await answer()).toEqual({ saved: true });
    expect(lookupTokens()).toEqual([undefined]);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: true, detail: "app" }]);
  });

  it("gives today's message and saves nothing when the connection can't give a token", async () => {
    connectedButRevoked();
    expect(await answer()).toEqual({ error: LOOKUP_FAILED });
    expect(catalogue.getSong).not.toHaveBeenCalled();
    expect(answerSaved()).toBe(false);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: false, detail: "user-expired" }]);
  });

  it("gives today's message and saves nothing when Spotify fails the person's token, with no retry", async () => {
    connected();
    catalogue.getSong.mockImplementation(async () => {
      throw new SpotifyError("Spotify song lookup failed", 503, "unavailable");
    });
    expect(await answer()).toEqual({ error: LOOKUP_FAILED });
    expect(lookupTokens()).toEqual(["ACCESS-STORED"]);
    expect(answerSaved()).toBe(false);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: false, detail: "user-error" }]);
  });

  it("records a failure with Radia's keys as app-rate-limited", async () => {
    catalogue.getSong.mockImplementation(async () => {
      throw new SpotifyError("Spotify song lookup failed", 429, { error: { status: 429, message: "API rate limit exceeded" } });
    });
    expect(await answer()).toEqual({ error: LOOKUP_FAILED });
    expect(lookupTokens()).toEqual([undefined]);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: false, detail: "app-rate-limited" }]);
  });
});
