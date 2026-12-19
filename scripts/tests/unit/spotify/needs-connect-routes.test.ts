// The picker's search (GET /api/search), saving a pick (savePick) and
// answering the Midweek Mix (submitMixAnswer) for someone who isn't
// connected to Spotify, now that Radia's own keys are gone: no connection,
// the feature switched off, or a connection Spotify refused (and removed).
// - The search answers 403 with { error, needsSpotify: true }.
// - The saves return { error, needsSpotify: true } and save nothing.
// - Spotify is never asked and no timing is recorded.
// - Other failures keep their usual messages, without needsSpotify.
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
import type { CatalogueSong } from "@/lib/music/service";
import { fake } from "../support/fake-supabase";
import { runAfter } from "../support/next";
import { signOut, testUser } from "../support/user";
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

const NOW = Date.parse("2026-12-17T03:00:00.000Z");
const SECOND = 1000;
const TRACK_ID = "3n3Ppam7vgaVa1iaRUc9Lp";
const PROMPT_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const CONNECT_TO_SEARCH = { error: "Connect your Spotify to search for songs.", needsSpotify: true };
const CONNECT_TO_PICK = { error: "Connect your Spotify to pick a song.", needsSpotify: true };
const SEARCH_FAILED = "Search isn’t working right now. Please try again.";
const LOOKUP_FAILED = "Spotify isn’t responding right now. Please try again.";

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

let spotify: SpotifyStandIn;
let table: ConnectionsTable;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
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

// The three ways of not being connected, and whether Spotify is asked
// nothing at all (a refused connection has asked its token endpoint, so
// whether that's timed isn't checked here).
const NOT_CONNECTED: [string, () => void, boolean][] = [
  ["with no connection", () => {}, true],
  [
    "with the feature switched off, even with a connection",
    () => {
      connected();
      switchOff();
    },
    true,
  ],
  ["whose connection Spotify refused (and removed)", connectedButRevoked, false],
];

// Every timing recorded, once the after() work has run.
async function timingsRecorded(): Promise<unknown[]> {
  await runAfter();
  return fake()
    .callsFor("rpc:record_timings")
    .flatMap((call) => (call.args[0] as { p_events: unknown[] }).p_events);
}

const get = (path: string) => new NextRequest(`https://radia.test${path}`);

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

// What savePick gave back, or what it threw (a redirect once it has saved).
const pickOutcome = (values: Record<string, string> = {}) =>
  savePick({}, form({ trackId: TRACK_ID, caption: "", ...values })).catch((thrown: unknown) => thrown);
const answer = (values: Record<string, string> = {}) =>
  submitMixAnswer({}, form({ promptId: PROMPT_ID, trackId: TRACK_ID, caption: "", ...values }));

const pickSaved = () => fake().callsFor("table:picks").some((call) => ["insert", "upsert", "update"].includes(call.method));
const answerSaved = () => fake().callsFor("table:mix_answers").some((call) => ["insert", "upsert", "update"].includes(call.method));

describe("GET /api/search, not connected", () => {
  for (const [label, setUp, asksNobody] of NOT_CONNECTED) {
    it(`asks someone ${label} to connect: 403 with needsSpotify, asking the catalogue nothing`, async () => {
      setUp();
      const response = await searchSongs(get("/api/search?q=killers"));
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual(CONNECT_TO_SEARCH);
      expect(catalogue.search).not.toHaveBeenCalled();
      if (asksNobody) {
        expect(spotify.sent).toEqual([]);
        expect(await timingsRecorded()).toEqual([]);
      }
    });
  }

  it("keeps asking to connect on the next search, once a refused connection has gone", async () => {
    connectedButRevoked();
    expect((await searchSongs(get("/api/search?q=killers"))).status).toBe(403);
    expect(table.rowFor(testUser.id)).toBeUndefined();
    const again = await searchSongs(get("/api/search?q=brightside"));
    expect(again.status).toBe(403);
    expect(await again.json()).toEqual(CONNECT_TO_SEARCH);
    expect(catalogue.search).not.toHaveBeenCalled();
  });

  it("still gives no songs for a search too short to run, without checking the connection", async () => {
    expect((await searchSongs(get("/api/search?q=killers"))).status).toBe(403);
    const short = await searchSongs(get("/api/search?q=k"));
    expect(short.status).toBe(200);
    expect(await short.json()).toEqual({ tracks: [] });
  });

  it("still answers 401 to a logged-out visitor, never needsSpotify", async () => {
    expect((await searchSongs(get("/api/search?q=killers"))).status).toBe(403);
    signOut();
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(response.status).toBe(401);
    expect(await response.json()).not.toHaveProperty("needsSpotify");
  });

  it("answers 502 without needsSpotify when the connection fails for another reason", async () => {
    expect((await searchSongs(get("/api/search?q=killers"))).status).toBe(403);
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(500, {}));
    const response = await searchSongs(get("/api/search?q=killers"));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: SEARCH_FAILED });
    expect(table.rowFor(testUser.id)).toBeDefined();
  });
});

describe("savePick, not connected", () => {
  for (const [label, setUp, asksNobody] of NOT_CONNECTED) {
    it(`saves nothing for someone ${label}, and asks them to connect`, async () => {
      setUp();
      expect(await pickOutcome({ caption: "Tune" })).toEqual(CONNECT_TO_PICK);
      expect(catalogue.getSong).not.toHaveBeenCalled();
      expect(pickSaved()).toBe(false);
      if (asksNobody) {
        expect(spotify.sent).toEqual([]);
        expect(await timingsRecorded()).toEqual([]);
      }
    });
  }

  it("won't change only the caption of an existing pick without a connection", async () => {
    fake().answer("table:picks", {
      data: { id: "pick-1", spotify_track_id: TRACK_ID, preview_url: null, album_colour: "#111111", music: null },
    });
    expect(await pickOutcome({ caption: "New words" })).toEqual(CONNECT_TO_PICK);
    expect(catalogue.getSong).not.toHaveBeenCalled();
    expect(pickSaved()).toBe(false);
  });

  it("keeps the usual message, without needsSpotify, when the connection fails for another reason", async () => {
    expect(await pickOutcome()).toEqual(CONNECT_TO_PICK);
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(500, {}));
    expect(await pickOutcome()).toEqual({ error: LOOKUP_FAILED });
    expect(pickSaved()).toBe(false);
  });
});

describe("submitMixAnswer, not connected", () => {
  for (const [label, setUp, asksNobody] of NOT_CONNECTED) {
    it(`saves nothing for someone ${label}, and asks them to connect`, async () => {
      setUp();
      expect(await answer({ caption: "Tune" })).toEqual(CONNECT_TO_PICK);
      expect(catalogue.getSong).not.toHaveBeenCalled();
      expect(answerSaved()).toBe(false);
      if (asksNobody) {
        expect(spotify.sent).toEqual([]);
        expect(await timingsRecorded()).toEqual([]);
      }
    });
  }

  it("keeps the usual message, without needsSpotify, when the connection fails for another reason", async () => {
    expect(await answer()).toEqual(CONNECT_TO_PICK);
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(500, {}));
    expect(await answer()).toEqual({ error: LOOKUP_FAILED });
    expect(answerSaved()).toBe(false);
  });
});
