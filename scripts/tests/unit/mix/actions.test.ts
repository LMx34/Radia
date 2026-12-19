// Answering the Midweek Mix and editing your caption (src/features/mix/actions.ts),
// as the signed-in person.
// - submitMixAnswer: checks the caption and that a song was chosen first,
//   then looks the song up on the server (never trusting the browser) and
//   inserts one new answer; the database refuses it once the mix has closed
//   (42501) or if you'd already answered (23505).
// - saveMixCaption: changes only the caption of your own answer, at any time.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveMixCaption, submitMixAnswer } from "@/features/mix/actions";
import { SongDetails, type SongDetailsData } from "@/lib/music/schema";
import { SpotifyNotConnectedError } from "@/features/spotify/lookups";
import { MusicError } from "@/lib/music/service";
import { fake } from "../support/fake-supabase";
import { nextState } from "../support/next";
import { signIn, signOut, testUser } from "../support/user";
import { filtersOn, insertedInto, methodsOn } from "../lib/db/helpers";
import {
  ANSWER_ID,
  answerLikeSupabase,
  answerRow,
  COVER,
  FRIDAY_MORNING,
  ITUNES,
  PROMPT,
  rejection,
  songData,
  TRACK_ID,
} from "./answer-kit";

const ANSWERS = "table:mix_answers";
const SOMEONE_ELSE = "99999999-9999-4999-8999-999999999999";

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

// The server's secret key must never be used here: count any use of it.
const secretKey = vi.hoisted(() => ({ used: 0 }));
vi.mock("@/lib/supabase/admin", async () => {
  const { fake } = await import("../support/fake-supabase");
  return {
    createAdminClient: () => {
      secretKey.used += 1;
      return fake().client;
    },
  };
});

// The song the pretend music service finds: two artists, so the artist line
// shows how they're joined.
const found = (changes: Partial<SongDetailsData> = {}) => songData({ artists: ["The Killers", "Guest"], ...changes });

// The SongDetails the pretend music service gives for `data`.
function songFrom(data: SongDetailsData) {
  const { v: _version, ...rest } = data;
  void _version;
  return SongDetails.create(rest);
}

function form(values: Record<string, string>) {
  const formData = new FormData();
  for (const [name, value] of Object.entries(values)) formData.set(name, value);
  return formData;
}

const submit = (values: Record<string, string> = {}) =>
  submitMixAnswer({}, form({ promptId: PROMPT.id, trackId: TRACK_ID, caption: "", ...values }));

const saveCaption = (values: Record<string, string> = {}) =>
  saveMixCaption({}, form({ answerId: ANSWER_ID, caption: "", ...values }));

// The one row given to insert() on mix_answers.
function insertedRow(): Record<string, unknown> {
  const rows = insertedInto(fake(), ANSWERS);
  expect(rows, "one answer was inserted").toHaveLength(1);
  return (rows[0] ?? {}) as Record<string, unknown>;
}

// What was given to update() on mix_answers.
const updateArgs = () => fake().argsOf(ANSWERS, "update");

beforeEach(() => {
  // Nothing here may reach the internet.
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("No network in unit tests"))));
  vi.spyOn(console, "error").mockImplementation(() => {});
  services.getSong.mockImplementation(async () => songFrom(found()));
  services.findAlbumColour.mockResolvedValue("#3a86ff");
  secretKey.used = 0;
  answerLikeSupabase(fake());
  // The database accepts the write and gives the row back, if asked.
  fake().answer(ANSWERS, { data: [answerRow()] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("submitMixAnswer", () => {
  it("sends logged-out visitors to log in, without looking anything up or saving", async () => {
    signOut();
    expect(await rejection(submit())).toEqual(expect.objectContaining({ url: "/login" }));
    expect(services.getSong).not.toHaveBeenCalled();
    expect(fake().wasCalled(ANSWERS)).toBe(false);
  });

  it("saves your answer as one new row with the song's details, and refreshes the page without leaving it", async () => {
    expect(await submit({ caption: "Tune" })).toEqual({ saved: true });
    expect(insertedRow()).toEqual({
      prompt_id: PROMPT.id,
      user_id: testUser.id,
      spotify_track_id: TRACK_ID,
      track_name: "Mr. Brightside",
      artist_name: "The Killers, Guest",
      album_name: "Hot Fuss",
      album_art_url: COVER,
      spotify_url: `https://open.spotify.com/track/${TRACK_ID}`,
      preview_url: ITUNES,
      album_colour: "#3a86ff",
      music: found(),
      caption: "Tune",
    });
    expect(nextState.refreshes).toBe(1);
  });

  it("inserts, never upserts or updates", async () => {
    expect(await submit()).toEqual({ saved: true });
    const methods = methodsOn(fake(), ANSWERS);
    expect(methods).toContain("insert");
    expect(methods).not.toContain("upsert");
    expect(methods).not.toContain("update");
  });

  it("never sends created_at or updated_at, which the database sets", async () => {
    expect(await submit()).toEqual({ saved: true });
    const row = insertedRow();
    expect(row).toHaveProperty("spotify_track_id", TRACK_ID);
    expect(row).not.toHaveProperty("created_at");
    expect(row).not.toHaveProperty("updated_at");
  });

  it("looks the song up on the server with the track in the form, and the cover's colour", async () => {
    expect(await submit()).toEqual({ saved: true });
    expect(services.getSong).toHaveBeenCalledTimes(1);
    expect(services.getSong.mock.calls[0]?.[0]).toBe(testUser.id);
    expect(services.getSong.mock.calls[0]?.[1]).toBe(TRACK_ID);
    expect(services.findAlbumColour).toHaveBeenCalledWith(COVER);
  });

  it("uses the music service's details, never the browser's", async () => {
    const fromBrowser = {
      trackName: "Fake",
      track_name: "Fake",
      artistName: "Fake",
      albumArtUrl: "https://evil.example/cover.jpg",
      previewUrl: "https://evil.example/preview.mp3",
      spotifyUrl: "https://evil.example/track",
      explicit: "false",
      albumColour: "#000000",
    };
    expect(await submit(fromBrowser)).toEqual({ saved: true });
    expect(insertedRow()).toMatchObject({
      track_name: "Mr. Brightside",
      artist_name: "The Killers, Guest",
      album_art_url: COVER,
      preview_url: ITUNES,
      spotify_url: `https://open.spotify.com/track/${TRACK_ID}`,
      album_colour: "#3a86ff",
      music: found(),
    });
  });

  it("keeps the explicit flag from the music service in the song's details", async () => {
    services.getSong.mockImplementation(async () => songFrom(found({ explicit: true })));
    expect(await submit()).toEqual({ saved: true });
    expect(insertedRow().music).toEqual(found({ explicit: true }));
  });

  it("puts only Apple's preview in preview_url, never Deezer's", async () => {
    services.getSong.mockImplementation(async () => songFrom(found({ previews: { itunes: null, deezerId: "3135556" } })));
    expect(await submit()).toEqual({ saved: true });
    expect(insertedRow()).toMatchObject({
      preview_url: null,
      music: expect.objectContaining({ previews: { itunes: null, deezerId: "3135556" } }),
    });
  });

  it("saves the answer as the signed-in person, whatever the form says", async () => {
    signIn({ id: "22222222-2222-4222-8222-222222222222" });
    expect(await submit({ userId: SOMEONE_ELSE, user_id: SOMEONE_ELSE })).toEqual({ saved: true });
    expect(insertedRow().user_id).toBe("22222222-2222-4222-8222-222222222222");
  });

  it("saves it with the signed-in person's own login, never the server's secret key", async () => {
    expect(await submit()).toEqual({ saved: true });
    expect(fake().wasCalled(ANSWERS)).toBe(true);
    expect(secretKey.used).toBe(0);
  });

  it("tidies the caption's spaces and line breaks", async () => {
    expect(await submit({ caption: "  so \n\n  good   " })).toEqual({ saved: true });
    expect(insertedRow().caption).toBe("so good");
  });

  it("saves an empty caption as no caption", async () => {
    expect(await submit({ caption: "" })).toEqual({ saved: true });
    expect(insertedRow().caption).toBeNull();
  });

  it("saves no caption when the form has no caption at all", async () => {
    const formData = form({ promptId: PROMPT.id, trackId: TRACK_ID });
    expect(await submitMixAnswer({}, formData)).toEqual({ saved: true });
    expect(insertedRow().caption).toBeNull();
  });

  it("saves a caption of only spaces as no caption", async () => {
    expect(await submit({ caption: "   \n  " })).toEqual({ saved: true });
    expect(insertedRow().caption).toBeNull();
  });

  it("accepts a caption of 150 characters", async () => {
    expect(await submit({ caption: "a".repeat(150) })).toEqual({ saved: true });
    expect(insertedRow().caption).toBe("a".repeat(150));
  });

  it("counts an emoji as one character", async () => {
    expect(await submit({ caption: "🎸".repeat(150) })).toEqual({ saved: true });
    expect(insertedRow().caption).toBe("🎸".repeat(150));
  });

  it("counts the caption after tidying, as it will be saved", async () => {
    const typed = `${"a".repeat(75)}     ${"b".repeat(74)}`;
    expect(await submit({ caption: typed })).toEqual({ saved: true });
    expect(insertedRow().caption).toBe(`${"a".repeat(75)} ${"b".repeat(74)}`);
  });

  it("refuses a caption over 150 characters before looking anything up or saving", async () => {
    expect(await submit({ caption: "a".repeat(151) })).toEqual({
      error: "Please keep your caption to 150 characters or fewer.",
    });
    expect(services.getSong).not.toHaveBeenCalled();
    expect(fake().calls).toEqual([]);
  });

  it("asks you to choose a song when none was selected, before looking anything up or saving", async () => {
    expect(await submit({ trackId: "" })).toEqual({ error: "Please choose a song first." });
    expect(await submitMixAnswer({}, form({ promptId: PROMPT.id, caption: "Tune" }))).toEqual({
      error: "Please choose a song first.",
    });
    expect(services.getSong).not.toHaveBeenCalled();
    expect(fake().calls).toEqual([]);
  });

  it("says Spotify isn't responding when the music service fails, and saves nothing", async () => {
    services.getSong.mockRejectedValue(new MusicError("Spotify is down"));
    expect(await submit()).toEqual({ error: "Spotify isn’t responding right now. Please try again." });
    expect(services.getSong).toHaveBeenCalled();
    expect(fake().argsOf(ANSWERS, "insert")).toBeUndefined();
  });

  it("asks someone who isn't connected to Spotify to connect, and saves nothing", async () => {
    services.getSong.mockRejectedValue(new SpotifyNotConnectedError("not connected"));
    expect(await submit({ caption: "Tune" })).toEqual({ error: "Connect your Spotify to pick a song.", needsSpotify: true });
    expect(services.getSong.mock.calls[0]?.[0]).toBe(testUser.id);
    expect(fake().argsOf(ANSWERS, "insert")).toBeUndefined();
  });

  it("says the song wasn't found when Spotify has no such song, and saves nothing", async () => {
    services.getSong.mockResolvedValue(null);
    expect(await submit({ trackId: "../me" })).toEqual({
      error: "We couldn’t find that song on Spotify. Please choose another.",
    });
    expect(services.getSong.mock.calls[0]?.[1]).toBe("../me");
    expect(fake().argsOf(ANSWERS, "insert")).toBeUndefined();
  });

  it("says the mix has closed when the database refuses the answer (42501), and refreshes the page", async () => {
    fake().answer(ANSWERS, { error: { code: "42501", message: "new row violates row-level security policy" } });
    expect(await submit()).toEqual({ error: "The Midweek Mix has closed, so your answer wasn’t saved." });
    expect(nextState.refreshes).toBe(1);
  });

  it("says you've already answered when the database has your earlier answer (23505), and refreshes the page", async () => {
    fake().answer(ANSWERS, { error: { code: "23505", message: "duplicate key value violates unique constraint" } });
    expect(await submit()).toEqual({ error: "You’ve already answered this one." });
    expect(nextState.refreshes).toBe(1);
  });

  it("gives a general message for any other failure", async () => {
    fake().answer(ANSWERS, { error: { code: "XX000", message: "boom" } });
    expect(await submit()).toEqual({ error: "We couldn’t save your answer. Please try again." });
  });
});

describe("saveMixCaption", () => {
  it("sends logged-out visitors to log in, without saving", async () => {
    signOut();
    expect(await rejection(saveCaption({ caption: "New words" }))).toEqual(expect.objectContaining({ url: "/login" }));
    expect(fake().wasCalled(ANSWERS)).toBe(false);
  });

  it("changes only the caption of that answer, asks for the row back, and refreshes the page", async () => {
    fake().answer(ANSWERS, { data: [answerRow({ caption: "New words" })] });
    expect(await saveCaption({ caption: "New words" })).toEqual({ saved: true });
    expect(updateArgs()).toEqual([{ caption: "New words" }]);
    expect(filtersOn(fake(), ANSWERS)).toMatchObject({ id: ANSWER_ID, user_id: testUser.id });
    expect(methodsOn(fake(), ANSWERS)).toContain("select");
    expect(nextState.refreshes).toBe(1);
  });

  it("never inserts or upserts, so the song can't change", async () => {
    expect(await saveCaption({ caption: "New words" })).toEqual({ saved: true });
    const methods = methodsOn(fake(), ANSWERS);
    expect(methods).toContain("update");
    expect(methods).not.toContain("insert");
    expect(methods).not.toContain("upsert");
  });

  it("only changes the signed-in person's own answer, whatever the form says", async () => {
    signIn({ id: "22222222-2222-4222-8222-222222222222" });
    expect(await saveCaption({ caption: "New words", userId: SOMEONE_ELSE, user_id: SOMEONE_ELSE })).toEqual({ saved: true });
    expect(filtersOn(fake(), ANSWERS)).toMatchObject({ id: ANSWER_ID, user_id: "22222222-2222-4222-8222-222222222222" });
    expect(updateArgs()).toEqual([{ caption: "New words" }]);
  });

  it("saves with the signed-in person's own login, never the server's secret key", async () => {
    expect(await saveCaption({ caption: "New words" })).toEqual({ saved: true });
    expect(fake().wasCalled(ANSWERS)).toBe(true);
    expect(secretKey.used).toBe(0);
  });

  it("tidies the caption's spaces and line breaks", async () => {
    expect(await saveCaption({ caption: "  so \n\n  good   " })).toEqual({ saved: true });
    expect(updateArgs()).toEqual([{ caption: "so good" }]);
  });

  it("removes the caption when it's saved empty", async () => {
    expect(await saveCaption({ caption: "" })).toEqual({ saved: true });
    expect(updateArgs()).toEqual([{ caption: null }]);
  });

  it("removes the caption when it's only spaces", async () => {
    expect(await saveCaption({ caption: "   \n " })).toEqual({ saved: true });
    expect(updateArgs()).toEqual([{ caption: null }]);
  });

  it("accepts 150 characters, counting an emoji as one", async () => {
    expect(await saveCaption({ caption: "🎸".repeat(150) })).toEqual({ saved: true });
    expect(updateArgs()).toEqual([{ caption: "🎸".repeat(150) }]);
  });

  it("refuses a caption over 150 characters before saving anything", async () => {
    expect(await saveCaption({ caption: "a".repeat(151) })).toEqual({
      error: "Please keep your caption to 150 characters or fewer.",
    });
    expect(fake().calls).toEqual([]);
  });

  it("saves at any time, even after the mix has closed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FRIDAY_MORNING);
    // If the prompt were looked at, it has closed.
    fake().answer("table:mix_prompts", { data: [PROMPT] });
    expect(await saveCaption({ caption: "Still a banger" })).toEqual({ saved: true });
    expect(updateArgs()).toEqual([{ caption: "Still a banger" }]);
  });

  it("says it couldn't save, on a database error", async () => {
    fake().answer(ANSWERS, { error: { code: "XX000", message: "boom" } });
    expect(await saveCaption({ caption: "New words" })).toEqual({ error: "We couldn’t save your caption. Please try again." });
  });

  it("says it couldn't save when no answer was changed (not yours, or no such answer)", async () => {
    fake().answer(ANSWERS, { data: [] });
    expect(await saveCaption({ caption: "New words" })).toEqual({ error: "We couldn’t save your caption. Please try again." });
    expect(updateArgs()).toEqual([{ caption: "New words" }]);
  });
});
