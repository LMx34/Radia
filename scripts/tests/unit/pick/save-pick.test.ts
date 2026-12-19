// Saving your song of the week (savePick in src/features/pick/actions.ts):
// the caption rules, the music service's answer (and the pick's previous
// details it's given), what's saved in the old columns and in picks.music,
// which reveal it's for, reusing the colour when the song hasn't changed,
// and what you're told when something goes wrong.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { savePick } from "@/features/pick/actions";
import { SongDetails, type SongDetailsData } from "@/lib/music/schema";
import { SpotifyNotConnectedError } from "@/features/spotify/lookups";
import { MusicError } from "@/lib/music/service";
import { fake } from "../support/fake-supabase";
import { signOut, testUser } from "../support/user";

// What a promise rejected with, or undefined if it didn't reject.
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error;
  }
}

const services = vi.hoisted(() => ({
  getSong: vi.fn(),
  findAlbumColour: vi.fn(),
}));
// The song lookup made as the person (getSongFor(userId, id, options)).
vi.mock("@/features/spotify/lookups", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/spotify/lookups")>()),
  getSongFor: services.getSong,
}));
vi.mock("@/features/pick/album-art", () => ({ findAlbumColour: services.findAlbumColour }));

const PREVIOUS = Date.parse("2026-11-29T03:00:00Z");
const NEXT = Date.parse("2026-12-06T03:00:00Z");
vi.mock("@/features/reveal/times", () => ({
  getRevealTimes: async () => ({ now: NEXT - 3_600_000, previous: PREVIOUS, next: NEXT, testEveryMinutes: null }),
}));

const TRACK_ID = "3n3Ppam7vgaVa1iaRUc9Lp";
const ITUNES = "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/preview.m4a";

const songData = (changes: Partial<SongDetailsData> = {}): SongDetailsData => ({
  v: 2,
  spotifyId: TRACK_ID,
  title: "Mr. Brightside",
  artists: ["The Killers", "Guest"],
  album: "Hot Fuss",
  durationMs: 222_973,
  isrc: "USIR20400274",
  cover: { large: "https://i.scdn.co/image/big", small: "https://i.scdn.co/image/small" },
  links: {
    spotify: `https://open.spotify.com/track/${TRACK_ID}`,
    appleMusic: "https://music.apple.com/au/album/hot-fuss/1?i=2",
    deezer: "https://www.deezer.com/track/3135556",
  },
  previews: { itunes: ITUNES, deezerId: "3135556" },
  explicit: false,
  ...changes,
});

// The SongDetails the pretend music service gives for `data`.
function songFrom(data: SongDetailsData) {
  const { v: _version, ...rest } = data;
  void _version;
  return SongDetails.create(rest);
}

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const save = (values: Record<string, string>) => savePick({}, form({ trackId: TRACK_ID, ...values }));

// What was sent to the database as the pick.
function savedPick() {
  const args = fake().argsOf("table:picks", "upsert");
  expect(args, "a pick was saved").toBeDefined();
  return (args ?? [{}, {}]) as [Record<string, unknown>, { onConflict: string }];
}

// The `previous` the music service was given, as plain data (or null).
function previousGiven() {
  const options = services.getSong.mock.calls[0]?.[2] as { previous?: SongDetails | null } | undefined;
  expect(services.getSong, "the music service was asked").toHaveBeenCalled();
  const previous = options?.previous;
  return previous === null ? null : previous?.toJSON?.();
}

beforeEach(() => {
  // Nothing here may reach the internet.
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("No network in unit tests"))));
  vi.spyOn(console, "error").mockImplementation(() => {});
  services.getSong.mockImplementation(async () => songFrom(songData()));
  services.findAlbumColour.mockResolvedValue("#3a86ff");
});

describe("savePick", () => {
  it("sends logged-out visitors to log in", async () => {
    signOut();
    expect(await rejection(save({}))).toEqual(expect.objectContaining({ url: "/login" }));
    expect(services.getSong).not.toHaveBeenCalled();
  });

  it("saves the song for the upcoming reveal, then goes Home", async () => {
    expect(await rejection(save({ caption: "Tune" }))).toEqual(expect.objectContaining({ url: "/" }));
    const [pick, options] = savedPick();
    expect(pick).toMatchObject({
      user_id: testUser.id,
      reveal_at: new Date(NEXT).toISOString(),
      spotify_track_id: TRACK_ID,
      track_name: "Mr. Brightside",
      artist_name: "The Killers, Guest",
      album_name: "Hot Fuss",
      album_art_url: "https://i.scdn.co/image/big",
      spotify_url: `https://open.spotify.com/track/${TRACK_ID}`,
      preview_url: ITUNES,
      album_colour: "#3a86ff",
      caption: "Tune",
    });
    expect(options).toEqual({ onConflict: "user_id,reveal_at" });
  });

  it("saves the song's full details in picks.music", async () => {
    expect(await rejection(save({}))).toEqual(expect.objectContaining({ url: "/" }));
    expect(savedPick()[0].music).toEqual(songData());
  });

  it("asks the music service for the song in the form", async () => {
    expect(await rejection(save({}))).toEqual(expect.objectContaining({ url: "/" }));
    expect(services.getSong).toHaveBeenCalledWith(testUser.id, TRACK_ID, expect.objectContaining({ previous: null }));
  });

  it("never puts a Deezer preview in preview_url", async () => {
    services.getSong.mockImplementation(async () => songFrom(songData({ previews: { itunes: null, deezerId: "3135556" } })));
    expect(await rejection(save({}))).toEqual(expect.objectContaining({ url: "/" }));
    expect(savedPick()[0]).toMatchObject({
      preview_url: null,
      music: expect.objectContaining({ previews: { itunes: null, deezerId: "3135556" } }),
    });
  });

  it("still saves a song with no previews or other links", async () => {
    const bare = songData({
      previews: { itunes: null, deezerId: null },
      links: { spotify: `https://open.spotify.com/track/${TRACK_ID}`, appleMusic: null, deezer: null },
    });
    services.getSong.mockImplementation(async () => songFrom(bare));
    expect(await rejection(save({}))).toEqual(expect.objectContaining({ url: "/" }));
    expect(savedPick()[0]).toMatchObject({ spotify_track_id: TRACK_ID, preview_url: null, music: bare });
  });

  it("uses the music service's details, never the browser's", async () => {
    expect(await rejection(save({ trackName: "Fake", artistName: "Fake" }))).toEqual(expect.objectContaining({ url: "/" }));
    expect(savedPick()[0]).toMatchObject({ track_name: "Mr. Brightside", artist_name: "The Killers, Guest" });
  });

  it("tidies the caption's spaces and line breaks", async () => {
    expect(await rejection(save({ caption: "  so \n\n  good   " }))).toEqual(expect.objectContaining({ url: "/" }));
    expect(savedPick()[0].caption).toBe("so good");
  });

  it("saves a blank caption as none", async () => {
    expect(await rejection(save({ caption: "  \n " }))).toEqual(expect.objectContaining({ url: "/" }));
    expect(savedPick()[0].caption).toBeNull();
  });

  it("accepts 150 characters, counting an emoji as one, and refuses 151", async () => {
    expect(await rejection(save({ caption: "a".repeat(150) }))).toEqual(expect.objectContaining({ url: "/" }));
    expect(await rejection(save({ caption: "🎸".repeat(150) }))).toEqual(expect.objectContaining({ url: "/" }));
    expect(await save({ caption: "a".repeat(151) })).toEqual({
      error: "Please keep your caption to 150 characters or fewer.",
    });
  });

  it("counts the caption after tidying, as it will be saved", async () => {
    expect(await rejection(save({ caption: `${"a".repeat(75)}     ${"b".repeat(74)}` }))).toEqual(expect.objectContaining({ url: "/" }));
  });

  it("says so when Spotify has no such song (or the ID is nonsense)", async () => {
    services.getSong.mockResolvedValue(null);
    expect(await save({ trackId: "../me" })).toEqual({
      error: "We couldn’t find that song on Spotify. Please choose another.",
    });
    expect(services.getSong).toHaveBeenCalledWith(testUser.id, "../me", expect.anything());
    // Your stored pick may be read (for its details), but nothing is saved.
    expect(fake().argsOf("table:picks", "upsert")).toBeUndefined();
  });

  it("says so when the music service fails", async () => {
    services.getSong.mockRejectedValue(new MusicError("Spotify is down"));
    expect(await save({})).toEqual({ error: "Spotify isn’t responding right now. Please try again." });
    services.getSong.mockRejectedValue(new MusicError("refused", { reason: "expired" }));
    expect(await save({})).toEqual({ error: "Spotify isn’t responding right now. Please try again." });
    expect(services.getSong).toHaveBeenCalled();
    expect(fake().argsOf("table:picks", "upsert")).toBeUndefined();
  });

  it("asks someone who isn't connected to Spotify to connect, and saves nothing", async () => {
    services.getSong.mockRejectedValue(new SpotifyNotConnectedError("not connected"));
    expect(await save({ caption: "Tune" })).toEqual({ error: "Connect your Spotify to pick a song.", needsSpotify: true });
    expect(fake().argsOf("table:picks", "upsert")).toBeUndefined();
  });

  it("won't change only the caption of your pick without a Spotify connection", async () => {
    services.getSong.mockRejectedValue(new SpotifyNotConnectedError("not connected"));
    fake().answer(
      "table:picks",
      { data: { spotify_track_id: TRACK_ID, preview_url: ITUNES, album_colour: "#111111", music: songData() } },
      { data: null },
    );
    expect(await save({ caption: "New words" })).toEqual({ error: "Connect your Spotify to pick a song.", needsSpotify: true });
    expect(services.getSong).toHaveBeenCalledWith(testUser.id, TRACK_ID, expect.anything());
    expect(fake().argsOf("table:picks", "upsert")).toBeUndefined();
  });

  it("gives the music service the stored details of your pick, so it can keep the previews already found", async () => {
    const stored = songData({ previews: { itunes: "https://audio-ssl.itunes.apple.com/old.m4a", deezerId: "111" } });
    fake().answer(
      "table:picks",
      { data: { spotify_track_id: TRACK_ID, preview_url: "https://audio-ssl.itunes.apple.com/old.m4a", album_colour: "#111111", music: stored } },
      { data: null },
    );
    expect(await rejection(save({ caption: "New words" }))).toEqual(expect.objectContaining({ url: "/" }));
    expect(previousGiven()).toEqual(stored);
  });

  it("gives no previous details when you have no pick yet", async () => {
    expect(await rejection(save({}))).toEqual(expect.objectContaining({ url: "/" }));
    expect(previousGiven()).toBeNull();
  });

  it("gives no previous details when the stored ones are from a future version or corrupted", async () => {
    for (const music of [{ ...songData(), v: 3 }, { ...songData(), artists: [] }, "garbage", null]) {
      services.getSong.mockClear();
      fake().answer(
        "table:picks",
        { data: { spotify_track_id: TRACK_ID, preview_url: ITUNES, album_colour: "#111111", music } },
        { data: null },
      );
      expect(await rejection(save({}))).toEqual(expect.objectContaining({ url: "/" }));
      expect(previousGiven(), JSON.stringify(music)).toBeNull();
    }
  });

  it("keeps the colour already found when the song hasn't changed", async () => {
    fake().answer(
      "table:picks",
      { data: { spotify_track_id: TRACK_ID, preview_url: ITUNES, album_colour: "#111111", music: songData() } },
      { data: null },
    );
    expect(await rejection(save({ caption: "New words" }))).toEqual(expect.objectContaining({ url: "/" }));
    expect(services.findAlbumColour).not.toHaveBeenCalled();
    expect(savedPick()[0]).toMatchObject({ album_colour: "#111111", music: songData() });
  });

  it("works out the colour again for the same song if it was missing", async () => {
    fake().answer("table:picks", { data: { spotify_track_id: TRACK_ID, preview_url: null, album_colour: null, music: null } }, { data: null });
    expect(await rejection(save({}))).toEqual(expect.objectContaining({ url: "/" }));
    expect(services.findAlbumColour).toHaveBeenCalledWith("https://i.scdn.co/image/big");
    expect(savedPick()[0]).toMatchObject({ album_colour: "#3a86ff" });
  });

  it("works out the colour for a different song", async () => {
    fake().answer(
      "table:picks",
      { data: { spotify_track_id: "Other", preview_url: ITUNES, album_colour: "#000000", music: songData({ spotifyId: "Other" }) } },
      { data: null },
    );
    expect(await rejection(save({}))).toEqual(expect.objectContaining({ url: "/" }));
    expect(services.findAlbumColour).toHaveBeenCalledWith("https://i.scdn.co/image/big");
    expect(savedPick()[0]).toMatchObject({ album_colour: "#3a86ff", spotify_track_id: TRACK_ID });
  });

  it("only looks at your own pick for the upcoming reveal", async () => {
    expect(await rejection(save({}))).toEqual(expect.objectContaining({ url: "/" }));
    const filters = fake().callsFor("table:picks").filter((call) => call.method === "eq").map((call) => call.args);
    expect(filters).toEqual([
      ["user_id", testUser.id],
      ["reveal_at", new Date(NEXT).toISOString()],
    ]);
  });

  it("says the reveal has just happened when the database refuses it for that reason", async () => {
    fake().answer("table:picks", { data: null }, { error: { code: "42501", message: "new row violates row-level security policy" } });
    const result = await save({});
    expect(result.error).toMatch(/just been revealed/);
  });

  it("gives a friendly message for any other failure", async () => {
    fake().answer("table:picks", { data: null }, { error: { code: "XX000", message: "boom" } });
    expect(await save({})).toEqual({ error: "We couldn’t save your pick. Please try again." });
  });
});
