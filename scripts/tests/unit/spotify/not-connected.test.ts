// Getting songs for someone who isn't connected to Spotify
// (src/features/spotify/lookups.ts), now that Radia's own keys are gone:
// searchSongsFor, getSongFor and findPreviewsFor throw
// SpotifyNotConnectedError when the person has no connection, when the
// feature is switched off, or when Spotify refuses their connection's refresh
// (which removes it), asking Spotify, iTunes and Deezer nothing and recording
// no timing. findPreviewsFor gives a search result's previews looked up with
// the person's own token.
//
// The catalogue (Spotify's Web API) and the sources (iTunes, Deezer) are
// swapped for spies; the music service, the Spotify connection (session.ts)
// and startServerTiming are the real ones, with the fake Supabase, an
// in-memory spotify_connections table and a stand-in for Spotify's token
// endpoint.
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findPreviewsFor, getSongFor, searchSongsFor, SpotifyNotConnectedError } from "@/features/spotify/lookups";
import { sealToken } from "@/features/spotify/crypto";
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
const SOMEONE_ELSE = "22222222-2222-4222-8222-222222222222";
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
  sources.itunes.mockImplementation(async () => ({ previews: { itunes: ITUNES }, links: {} }));
  sources.deezer.mockImplementation(async () => ({ previews: { deezerId: "3135556" }, links: {} }));
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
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

// A connection whose refresh Spotify refuses with invalid_grant.
function connectedButRevoked() {
  table.rows.push(connection(testUser.id, 0));
  spotify.token(json(400, { error: "invalid_grant" }));
}

// The details of every timing recorded, once the after() work has run.
async function recordedDetails(): Promise<(string | null)[]> {
  await runAfter();
  return fake()
    .callsFor("rpc:record_timings")
    .flatMap((call) => (call.args[0] as { p_events: { detail: string | null }[] }).p_events)
    .map((event) => event.detail);
}

// Nothing was asked of Spotify (its Web API or its token endpoint), iTunes or Deezer.
function nobodyAsked() {
  expect(catalogue.search).not.toHaveBeenCalled();
  expect(catalogue.getSong).not.toHaveBeenCalled();
  expect(sources.itunes).not.toHaveBeenCalled();
  expect(sources.deezer).not.toHaveBeenCalled();
  expect(spotify.sent).toEqual([]);
}

// The three lookups, each asked for testUser.
const LOOKUPS: [string, () => Promise<unknown>][] = [
  ["searchSongsFor", () => searchSongsFor(testUser.id, "killers")],
  ["getSongFor", () => getSongFor(testUser.id, TRACK_ID)],
  ["findPreviewsFor", () => findPreviewsFor(testUser.id, TRACK_ID)],
];

describe("someone with no Spotify connection", () => {
  for (const [name, lookUp] of LOOKUPS) {
    it(`${name} refuses them as not connected, asking nobody and recording no timing`, async () => {
      // Someone else's connection is no use to them.
      table.rows.push(connection(SOMEONE_ELSE, 10 * 60 * SECOND));
      expect(await rejection(lookUp())).toBeInstanceOf(SpotifyNotConnectedError);
      nobodyAsked();
      expect(await recordedDetails()).toEqual([]);
    });
  }

  it("getSongFor refuses them even when given the pick's previous details", async () => {
    expect(await rejection(getSongFor(testUser.id, TRACK_ID, { previous: null }))).toBeInstanceOf(SpotifyNotConnectedError);
    nobodyAsked();
  });
});

describe("the feature switched off", () => {
  for (const [name, lookUp] of LOOKUPS) {
    it(`${name} refuses everyone as not connected, even with a connection, asking nobody and recording no timing`, async () => {
      connected();
      switchOff();
      expect(await rejection(lookUp())).toBeInstanceOf(SpotifyNotConnectedError);
      nobodyAsked();
      expect(await recordedDetails()).toEqual([]);
    });
  }

  it("counts a missing setting as switched off", async () => {
    connected();
    switchOn({ SPOTIFY_TOKEN_KEY: undefined });
    expect(await rejection(searchSongsFor(testUser.id, "killers"))).toBeInstanceOf(SpotifyNotConnectedError);
    nobodyAsked();
  });
});

describe("a connection Spotify no longer accepts", () => {
  for (const [name, lookUp] of LOOKUPS) {
    it(`${name} refuses them as not connected when Spotify refuses the refresh, removing the connection without asking the catalogue`, async () => {
      connectedButRevoked();
      expect(await rejection(lookUp())).toBeInstanceOf(SpotifyNotConnectedError);
      expect(table.rowFor(testUser.id)).toBeUndefined();
      expect(catalogue.search).not.toHaveBeenCalled();
      expect(catalogue.getSong).not.toHaveBeenCalled();
      expect(sources.itunes).not.toHaveBeenCalled();
      expect(sources.deezer).not.toHaveBeenCalled();
    });
  }

  it("refuses them as not connected when the tokens can't be decrypted", async () => {
    // Sealed with another key, as after SPOTIFY_TOKEN_KEY changes.
    table.rows.push(connection(testUser.id, 10 * 60 * SECOND, {}, randomBytes(32).toString("base64")));
    expect(await rejection(searchSongsFor(testUser.id, "killers"))).toBeInstanceOf(SpotifyNotConnectedError);
    expect(catalogue.search).not.toHaveBeenCalled();
  });

  it("treats them as not connected on the next lookup too, once the connection has gone, asking nobody", async () => {
    connectedButRevoked();
    expect(await rejection(searchSongsFor(testUser.id, "killers"))).toBeInstanceOf(SpotifyNotConnectedError);
    expect(spotify.tokenCalls()).toHaveLength(1);
    expect(await rejection(searchSongsFor(testUser.id, "killers"))).toBeInstanceOf(SpotifyNotConnectedError);
    expect(await rejection(getSongFor(testUser.id, TRACK_ID))).toBeInstanceOf(SpotifyNotConnectedError);
    expect(spotify.tokenCalls()).toHaveLength(1);
    expect(catalogue.search).not.toHaveBeenCalled();
    expect(catalogue.getSong).not.toHaveBeenCalled();
  });

  it("is still the usual error, not 'not connected', when the refresh fails any other way", async () => {
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(500, {}));
    const thrown = await rejection(findPreviewsFor(testUser.id, TRACK_ID));
    expect(thrown).toBeInstanceOf(MusicError);
    expect(thrown).not.toBeInstanceOf(SpotifyNotConnectedError);
    expect(table.rowFor(testUser.id)).toBeDefined();
    expect(catalogue.getSong).not.toHaveBeenCalled();
  });
});

describe("findPreviewsFor, connected", () => {
  it("gives the song's previews, looked up with the person's own token", async () => {
    connected();
    expect(await findPreviewsFor(testUser.id, TRACK_ID)).toEqual({ itunes: ITUNES, deezerId: "3135556" });
    expect(catalogue.getSong.mock.calls).toEqual([[TRACK_ID, "ACCESS-STORED"]]);
    expect(sources.itunes).toHaveBeenCalledWith(song);
    expect(sources.deezer).toHaveBeenCalledWith(song);
  });

  it("uses a refreshed token when the stored one is about to run out", async () => {
    table.rows.push(connection(testUser.id, 0));
    spotify.token(json(200, { access_token: "ACCESS-REFRESHED", token_type: "Bearer", expires_in: 3600 }));
    expect(await findPreviewsFor(testUser.id, TRACK_ID)).toEqual({ itunes: ITUNES, deezerId: "3135556" });
    expect(catalogue.getSong.mock.calls).toEqual([[TRACK_ID, "ACCESS-REFRESHED"]]);
  });

  it("gives null for a song Spotify doesn't have, without asking iTunes or Deezer", async () => {
    connected();
    catalogue.getSong.mockImplementation(async () => null);
    expect(await findPreviewsFor(testUser.id, "Missing123")).toBeNull();
    expect(catalogue.getSong.mock.calls).toEqual([["Missing123", "ACCESS-STORED"]]);
    expect(sources.itunes).not.toHaveBeenCalled();
    expect(sources.deezer).not.toHaveBeenCalled();
  });

  it("fails with a MusicError when Spotify fails the person's token", async () => {
    connected();
    catalogue.getSong.mockImplementation(async () => {
      throw new TypeError("fetch failed");
    });
    const thrown = await rejection(findPreviewsFor(testUser.id, TRACK_ID));
    expect(thrown).toBeInstanceOf(MusicError);
    expect(thrown).not.toBeInstanceOf(SpotifyNotConnectedError);
    expect(catalogue.getSong.mock.calls).toEqual([[TRACK_ID, "ACCESS-STORED"]]);
  });
});

describe("the admin centre's timings", () => {
  it("records user for lookups made with the person's token, and never app", async () => {
    connected();
    await searchSongsFor(testUser.id, "killers");
    await getSongFor(testUser.id, TRACK_ID);
    table.rows.length = 0;
    expect(await rejection(searchSongsFor(testUser.id, "killers"))).toBeInstanceOf(SpotifyNotConnectedError);
    expect(await rejection(getSongFor(testUser.id, TRACK_ID))).toBeInstanceOf(SpotifyNotConnectedError);
    const details = await recordedDetails();
    expect(details).toEqual(["user", "user"]);
  });
});
