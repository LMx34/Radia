// The Spotify calls for "Create in Spotify" (src/lib/music/providers/spotify.ts),
// always with the person's own token:
// - createPlaylist: POST /v1/me/playlists with the name, the description and
//   public: true or false, giving the new playlist's ID;
// - uploadPlaylistCover: PUT /v1/playlists/{id}/images with the base64 JPEG
//   as the body and Content-Type: image/jpeg.
// Spotify's failures throw SpotifyError, as the other calls do.
import { Buffer } from "node:buffer";
import { beforeEach, describe, expect, it } from "vitest";
import { SpotifyError, createPlaylist, uploadPlaylistCover } from "@/lib/music/providers/spotify";
import {
  QUOTA,
  SERVER_ERROR,
  UNAUTHORISED,
  answer,
  fakeSpotifyWeb,
  imagePlaylistIdOf,
  type SpotifyWeb,
  type WebReply,
} from "./save-week-kit";

const TOKEN = "ACCESS-their-own-token";
const PLAYLIST = "PlaylistAbc00000000001";
const NAME = "Road trip · Radia";
const DESCRIPTION = "Songs of the week from Radia";
const COVER = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(600, 0x41)]).toString("base64");

let web: SpotifyWeb;

beforeEach(() => {
  web = fakeSpotifyWeb();
});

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

describe("createPlaylist", () => {
  it("makes a private playlist in the person's account with their own token when asked for private, and gives its ID", async () => {
    const made = await createPlaylist(TOKEN, NAME, DESCRIPTION, false);
    expect(made).toEqual({ id: "NewPlaylist00000000001" });
    expect(web.to("create")).toHaveLength(1);
    const [request] = web.to("create");
    expect(request?.url.href).toBe("https://api.spotify.com/v1/me/playlists");
    expect(request?.method).toBe("POST");
    expect(request?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(request?.body).toMatchObject({ name: NAME, description: DESCRIPTION, public: false });
  });

  it("makes a public playlist when asked for public", async () => {
    expect(await createPlaylist(TOKEN, NAME, DESCRIPTION, true)).toEqual({ id: "NewPlaylist00000000001" });
    expect(web.to("create")).toHaveLength(1);
    expect(web.to("create")[0]?.body).toMatchObject({ name: NAME, description: DESCRIPTION, public: true });
  });

  it("never asks for Radia's own keys", async () => {
    await createPlaylist(TOKEN, NAME, DESCRIPTION, false);
    expect(web.sent.length).toBeGreaterThan(0);
    expect(web.to("token")).toEqual([]);
  });

  it.each(FAILURES)("throws SpotifyError after %s", async (_label, failure, status) => {
    web.reply.create = () => failure;
    expect(await rejection(createPlaylist(TOKEN, NAME, DESCRIPTION, false))).toEqual({ spotifyError: true, status });
  });

  it("rejects after a network error, rather than giving an ID", async () => {
    web.reply.create = () => "network";
    const outcome = await rejection(createPlaylist(TOKEN, NAME, DESCRIPTION, false));
    expect(web.to("create")).toHaveLength(1);
    expect(outcome).not.toHaveProperty("resolved");
  });
});

describe("uploadPlaylistCover", () => {
  it("puts the base64 JPEG as the body of /v1/playlists/{id}/images, as image/jpeg, with the person's token", async () => {
    expect(await rejection(uploadPlaylistCover(TOKEN, PLAYLIST, COVER))).toEqual({ resolved: undefined });
    expect(web.to("image")).toHaveLength(1);
    const [request] = web.to("image");
    expect(request?.url.origin).toBe("https://api.spotify.com");
    expect(request?.method).toBe("PUT");
    expect(imagePlaylistIdOf(request!)).toBe(PLAYLIST);
    expect(request?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(request?.contentType?.split(";")[0]?.trim().toLowerCase()).toBe("image/jpeg");
    expect(request?.raw).toBe(COVER);
  });

  it("sends nothing else to Spotify and never asks for Radia's own keys", async () => {
    await uploadPlaylistCover(TOKEN, PLAYLIST, COVER);
    expect(web.apiCalls()).toHaveLength(1);
    expect(web.to("token")).toEqual([]);
  });

  it.each(FAILURES)("throws SpotifyError after %s", async (_label, failure, status) => {
    web.reply.image = () => failure;
    expect(await rejection(uploadPlaylistCover(TOKEN, PLAYLIST, COVER))).toEqual({ spotifyError: true, status });
  });

  it("throws SpotifyError when Spotify refuses the image (400)", async () => {
    web.reply.image = () => answer(400, { error: { status: 400, message: "Bad request" } });
    expect(await rejection(uploadPlaylistCover(TOKEN, PLAYLIST, COVER))).toEqual({ spotifyError: true, status: 400 });
  });

  it("rejects after a network error", async () => {
    web.reply.image = () => "network";
    const outcome = await rejection(uploadPlaylistCover(TOKEN, PLAYLIST, COVER));
    expect(web.to("image")).toHaveLength(1);
    expect(outcome).not.toHaveProperty("resolved");
  });
});
