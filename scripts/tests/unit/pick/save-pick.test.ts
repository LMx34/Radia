// Saving your song of the week (savePick in src/features/pick/actions.ts):
// the caption rules, Spotify's answer, which reveal it's for, reusing the
// preview and colour when only the caption changes, and what you're told
// when something goes wrong.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { savePick } from "@/features/pick/actions";
import type { SpotifyTrack } from "@/features/pick/spotify";
import { fake } from "../support/fake-supabase";
import { signOut, testUser } from "../support/user";

const services = vi.hoisted(() => ({
  getTrack: vi.fn(),
  findPreviewUrl: vi.fn(),
  findAlbumColour: vi.fn(),
}));
vi.mock("@/features/pick/spotify", () => ({ getTrack: services.getTrack }));
vi.mock("@/features/pick/song-previews", () => ({ findPreviewUrl: services.findPreviewUrl }));
vi.mock("@/features/pick/album-art", () => ({ findAlbumColour: services.findAlbumColour }));

const PREVIOUS = Date.parse("2026-11-29T03:00:00Z");
const NEXT = Date.parse("2026-12-06T03:00:00Z");
vi.mock("@/features/reveal/times", () => ({
  getRevealTimes: async () => ({ now: NEXT - 3_600_000, previous: PREVIOUS, next: NEXT, testEveryMinutes: null }),
}));

const track: SpotifyTrack = {
  id: "3n3Ppam7vgaVa1iaRUc9Lp",
  name: "Mr. Brightside",
  artists: "The Killers",
  albumName: "Hot Fuss",
  albumArtUrl: "https://i.scdn.co/image/big",
  albumArtSmallUrl: "https://i.scdn.co/image/small",
  spotifyUrl: "https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp",
  durationMs: 222_973,
};
const PREVIEW = "https://audio-ssl.itunes.apple.com/itunes-assets/preview.m4a";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const save = (values: Record<string, string>) => savePick({}, form({ trackId: track.id, ...values }));

// What was sent to the database as the pick.
function savedPick() {
  const args = fake().argsOf("table:picks", "upsert");
  expect(args, "a pick was saved").toBeDefined();
  return args as [Record<string, unknown>, { onConflict: string }];
}

beforeEach(() => {
  services.getTrack.mockResolvedValue(track);
  services.findPreviewUrl.mockResolvedValue(PREVIEW);
  services.findAlbumColour.mockResolvedValue("#3a86ff");
});

describe("savePick", () => {
  it("sends logged-out visitors to log in", async () => {
    signOut();
    await expect(save({})).rejects.toMatchObject({ url: "/login" });
    expect(services.getTrack).not.toHaveBeenCalled();
  });

  it("saves the song for the upcoming reveal, then goes Home", async () => {
    await expect(save({ caption: "Tune" })).rejects.toMatchObject({ url: "/" });
    const [pick, options] = savedPick();
    expect(pick).toMatchObject({
      user_id: testUser.id,
      reveal_at: new Date(NEXT).toISOString(),
      spotify_track_id: track.id,
      track_name: track.name,
      artist_name: track.artists,
      album_name: track.albumName,
      album_art_url: track.albumArtUrl,
      spotify_url: track.spotifyUrl,
      preview_url: PREVIEW,
      album_colour: "#3a86ff",
      caption: "Tune",
    });
    expect(options).toEqual({ onConflict: "user_id,reveal_at" });
  });

  it("uses Spotify's details, never the browser's", async () => {
    await expect(save({ trackName: "Fake", artistName: "Fake" })).rejects.toMatchObject({ url: "/" });
    expect(savedPick()[0].track_name).toBe("Mr. Brightside");
  });

  it("tidies the caption's spaces and line breaks", async () => {
    await expect(save({ caption: "  so \n\n  good   " })).rejects.toMatchObject({ url: "/" });
    expect(savedPick()[0].caption).toBe("so good");
  });

  it("saves a blank caption as none", async () => {
    await expect(save({ caption: "  \n " })).rejects.toMatchObject({ url: "/" });
    expect(savedPick()[0].caption).toBeNull();
  });

  it("accepts 150 characters, counting an emoji as one, and refuses 151", async () => {
    await expect(save({ caption: "a".repeat(150) })).rejects.toMatchObject({ url: "/" });
    await expect(save({ caption: "🎸".repeat(150) })).rejects.toMatchObject({ url: "/" });
    expect(await save({ caption: "a".repeat(151) })).toEqual({
      error: "Please keep your caption to 150 characters or fewer.",
    });
  });

  it("counts the caption after tidying, as it will be saved", async () => {
    await expect(save({ caption: `${"a".repeat(75)}     ${"b".repeat(74)}` })).rejects.toMatchObject({ url: "/" });
  });

  it("says so when Spotify has no such song (or the ID is nonsense)", async () => {
    services.getTrack.mockResolvedValue(null);
    expect(await save({ trackId: "../me" })).toEqual({
      error: "We couldn’t find that song on Spotify. Please choose another.",
    });
    expect(fake().wasCalled("table:picks")).toBe(false);
  });

  it("says so when Spotify isn't answering", async () => {
    services.getTrack.mockRejectedValue(new Error("timeout"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await save({})).toEqual({ error: "Spotify isn’t responding right now. Please try again." });
  });

  it("keeps the preview and colour already found when only the caption changes", async () => {
    fake().answer(
      "table:picks",
      { data: { spotify_track_id: track.id, preview_url: "https://audio-ssl.itunes.apple.com/old.m4a", album_colour: "#111111" } },
      { data: null },
    );
    await expect(save({ caption: "New words" })).rejects.toMatchObject({ url: "/" });
    expect(services.findPreviewUrl).not.toHaveBeenCalled();
    expect(services.findAlbumColour).not.toHaveBeenCalled();
    expect(savedPick()[0]).toMatchObject({
      preview_url: "https://audio-ssl.itunes.apple.com/old.m4a",
      album_colour: "#111111",
    });
  });

  it("looks them up again for the same song if they were missing", async () => {
    fake().answer("table:picks", { data: { spotify_track_id: track.id, preview_url: null, album_colour: null } }, { data: null });
    await expect(save({})).rejects.toMatchObject({ url: "/" });
    expect(services.findPreviewUrl).toHaveBeenCalledOnce();
    expect(services.findAlbumColour).toHaveBeenCalledWith(track.albumArtUrl);
  });

  it("looks them up for a different song", async () => {
    fake().answer("table:picks", { data: { spotify_track_id: "Other", preview_url: "x", album_colour: "#000000" } }, { data: null });
    await expect(save({})).rejects.toMatchObject({ url: "/" });
    expect(services.findPreviewUrl).toHaveBeenCalledWith({
      trackName: track.name,
      artistName: track.artists,
      durationMs: track.durationMs,
    });
    expect(savedPick()[0]).toMatchObject({ preview_url: PREVIEW, album_colour: "#3a86ff" });
  });

  it("only looks at your own pick for the upcoming reveal", async () => {
    await expect(save({})).rejects.toMatchObject({ url: "/" });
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
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await save({})).toEqual({ error: "We couldn’t save your pick. Please try again." });
  });
});
