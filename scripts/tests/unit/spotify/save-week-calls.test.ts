// Setting a new playlist's songs (replacePlaylistSongs in
// src/lib/music/providers/spotify.ts), always with the person's own token:
// PUT /v1/playlists/{id}/items with the first 100 URIs, then POST the rest in
// 100s, in order; "not-found" when Spotify says the playlist is gone (404).
// Spotify's failures throw SpotifyError, as the other calls do. Making the
// playlist and uploading its cover are in save-week-create-calls.test.ts.
import { beforeEach, describe, expect, it } from "vitest";
import { SpotifyError, replacePlaylistSongs } from "@/lib/music/providers/spotify";
import {
  NOT_FOUND,
  QUOTA,
  SERVER_ERROR,
  UNAUTHORISED,
  fakeSpotifyWeb,
  playlistIdOf,
  urisOf,
  type SpotifyWeb,
  type WebReply,
} from "./save-week-kit";

const TOKEN = "ACCESS-their-own-token";
const PLAYLIST = "PlaylistAbc00000000001";

let web: SpotifyWeb;

beforeEach(() => {
  web = fakeSpotifyWeb();
});

const uri = (n: number) => `spotify:track:Trk${String(n).padStart(19, "0")}`;
const uris = (count: number) => Array.from({ length: count }, (_, index) => uri(index + 1));

// Whether a call rejected with a SpotifyError carrying this status.
async function rejection(promise: Promise<unknown>) {
  return promise.then(
    (value) => ({ resolved: value }),
    (error: unknown) => ({ spotifyError: error instanceof SpotifyError, status: (error as { status?: unknown })?.status }),
  );
}

const FAILURES: [string, WebReply, number | undefined][] = [
  ["401", UNAUTHORISED, 401],
  ["429 QUOTA_EXCEEDED", QUOTA, 429],
  ["500", SERVER_ERROR, 500],
];

describe("replacePlaylistSongs", () => {
  it("replaces the playlist's songs with one PUT when there are 100 or fewer, with the person's token", async () => {
    const songs = uris(100);
    expect(await replacePlaylistSongs(TOKEN, PLAYLIST, songs)).toBe("ok");
    expect(web.to("replace")).toHaveLength(1);
    expect(web.to("add")).toEqual([]);
    const [request] = web.to("replace");
    expect(request?.url.pathname).toBe(`/v1/playlists/${PLAYLIST}/items`);
    expect(request?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(urisOf(request)).toEqual(songs);
  });

  it("sends the first 100 with PUT, then the rest with POST in batches of 100, in order", async () => {
    const songs = uris(230);
    expect(await replacePlaylistSongs(TOKEN, PLAYLIST, songs)).toBe("ok");
    const calls = web.apiCalls();
    expect(calls.map((request) => request.method)).toEqual(["PUT", "POST", "POST"]);
    expect(calls.map((request) => playlistIdOf(request))).toEqual([PLAYLIST, PLAYLIST, PLAYLIST]);
    expect(calls.map((request) => urisOf(request))).toEqual([songs.slice(0, 100), songs.slice(100, 200), songs.slice(200)]);
    expect(calls.every((request) => request.authorization === `Bearer ${TOKEN}`)).toBe(true);
  });

  it("sends exactly 200 as one PUT and one POST", async () => {
    const songs = uris(200);
    await replacePlaylistSongs(TOKEN, PLAYLIST, songs);
    expect(web.apiCalls().map((request) => [request.method, urisOf(request)?.length])).toEqual([
      ["PUT", 100],
      ["POST", 100],
    ]);
  });

  it("gives not-found when Spotify says the playlist is gone (404), without adding the rest", async () => {
    web.reply.replace = () => NOT_FOUND;
    expect(await replacePlaylistSongs(TOKEN, PLAYLIST, uris(150))).toBe("not-found");
    expect(web.to("add")).toEqual([]);
  });

  it.each(FAILURES)("throws SpotifyError when setting the songs fails with %s", async (_label, failure, status) => {
    web.reply.replace = () => failure;
    expect(await rejection(replacePlaylistSongs(TOKEN, PLAYLIST, uris(3)))).toEqual({ spotifyError: true, status });
  });

  it("throws SpotifyError when adding a later batch fails", async () => {
    web.reply.add = () => SERVER_ERROR;
    expect(await rejection(replacePlaylistSongs(TOKEN, PLAYLIST, uris(150)))).toEqual({ spotifyError: true, status: 500 });
  });
});
