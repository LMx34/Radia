// Where a chosen song came from, for the admin centre: savePick and
// submitMixAnswer read `chosenFrom` from the form (search, suggestion or
// playlist; anything else or nothing counts as search) and, after a
// successful save, record it in the server-only song_choices table (with
// the secret key, possibly inside after()): one record per pick (pick_id)
// and per answer (mix_answer_id), with the person, the source and the
// Brisbane date it was chosen (chosen_on). Re-saving a pick with the same
// song (a caption change) keeps the record; a different song replaces it. A
// failed save records nothing, and the actions' answers are unchanged.
//
// picks, mix_answers and song_choices are in-memory tables on the fake
// Supabase (song_choices with pick_id and mix_answer_id each unique); the
// person's song lookup (getSongFor) is swapped for a spy. The after() work is run after each
// action, so the record may be written there.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { savePick } from "@/features/pick/actions";
import { submitMixAnswer } from "@/features/mix/actions";
import { SongDetails, type SongDetailsData } from "@/lib/music/schema";
import { runAfter } from "../support/next";
import { testUser } from "../support/user";
import { switchOff } from "./kit";
import { memoryTable, type MemoryTable } from "./listening-kit";

const services = vi.hoisted(() => ({ getSong: vi.fn(), findAlbumColour: vi.fn() }));
// The song lookup made as the person (getSongFor), answered by the spy.
vi.mock("@/features/spotify/lookups", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/spotify/lookups")>()),
  getSongFor: (_userId: string, id: string, options?: unknown) => services.getSong(id, options),
}));
vi.mock("@/features/pick/album-art", () => ({ findAlbumColour: services.findAlbumColour }));

const PREVIOUS = Date.parse("2026-12-13T03:00:00Z");
const NEXT = Date.parse("2026-12-20T03:00:00Z");
vi.mock("@/features/reveal/times", () => ({
  getRevealTimes: async () => ({ now: NEXT - 3_600_000, previous: PREVIOUS, next: NEXT, testEveryMinutes: null }),
}));

// 3:30pm on Thursday 17 December UTC is 1:30am on Friday 18 December in
// Brisbane, so the Brisbane date isn't the UTC one.
const NOW = Date.parse("2026-12-17T15:30:00.000Z");
const TODAY = "2026-12-18";
// The next Brisbane day, a little before midnight UTC.
const TOMORROW_TIME = Date.parse("2026-12-18T23:00:00.000Z");
const TOMORROW = "2026-12-19";

const TRACK_A = "3n3Ppam7vgaVa1iaRUc9Lp";
const TRACK_B = "0VjIjW4GlUZAMYd2vXMi3b";
const PROMPT_ID = "5b0c6a3e-1f2d-4c3b-9a8e-7d6c5b4a3f21";

const songData = (spotifyId: string): SongDetailsData => ({
  v: 2,
  spotifyId,
  title: `Song ${spotifyId}`,
  artists: ["The Killers"],
  album: "Hot Fuss",
  durationMs: 222_973,
  isrc: "USIR20400274",
  cover: { large: "https://i.scdn.co/image/big", small: "https://i.scdn.co/image/small" },
  links: { spotify: `https://open.spotify.com/track/${spotifyId}`, appleMusic: null, deezer: null },
  previews: { itunes: null, deezerId: null },
  explicit: false,
});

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

// savePick goes Home when it works (redirect throws), so its answer is
// whatever it returned or threw; the after() work is then run.
async function pick(values: Record<string, string>) {
  let outcome: unknown;
  try {
    outcome = await savePick({}, form({ trackId: TRACK_A, ...values }));
  } catch (error) {
    outcome = error;
  }
  await runAfter();
  return outcome;
}

async function answer(values: Record<string, string>) {
  const outcome = await submitMixAnswer({}, form({ promptId: PROMPT_ID, trackId: TRACK_A, ...values }));
  await runAfter();
  return outcome;
}

let picks: MemoryTable;
let answers: MemoryTable;
let choices: MemoryTable;

// Each song_choices record: which pick or answer, whose, the source and the
// Brisbane date (an ID left out counts as null).
const records = () =>
  choices.rows.map((row) => ({
    pick_id: row.pick_id ?? null,
    mix_answer_id: row.mix_answer_id ?? null,
    user_id: row.user_id,
    source: row.source,
    chosen_on: typeof row.chosen_on === "string" ? row.chosen_on.slice(0, 10) : row.chosen_on,
  }));

// The record expected for the one pick, or the one answer.
const forPick = (source: string, chosenOn = TODAY) => [
  { pick_id: picks.rows[0]?.id, mix_answer_id: null, user_id: testUser.id, source, chosen_on: chosenOn },
];
const forAnswer = (source: string, chosenOn = TODAY) => [
  { pick_id: null, mix_answer_id: answers.rows[0]?.id, user_id: testUser.id, source, chosen_on: chosenOn },
];

// The sources of the records, for the shorter checks.
const recordedSources = () => records().map((record) => [record.source]);

beforeEach(() => {
  // Songs are looked up with Radia's keys here (the person's own connection
  // is covered by lookup-routes.test.ts).
  switchOff();
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("No network in unit tests"))));
  vi.spyOn(console, "error").mockImplementation(() => {});
  services.getSong.mockImplementation(async (id: string) => songFrom(songData(id)));
  services.findAlbumColour.mockResolvedValue("#3a86ff");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  picks = memoryTable("picks", { key: ["user_id", "reveal_at"], autoId: true });
  answers = memoryTable("mix_answers", { key: ["prompt_id", "user_id"], autoId: true });
  choices = memoryTable("song_choices", { unique: [["pick_id"], ["mix_answer_id"]] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("savePick: where the song was chosen from", () => {
  it.each([["suggestion"], ["playlist"], ["search"]])(
    "records %s for the pick after it's saved, with the person and today's Brisbane date",
    async (source) => {
      expect(await pick({ chosenFrom: source })).toEqual(expect.objectContaining({ url: "/" }));
      expect(picks.rows).toHaveLength(1);
      expect(records()).toEqual(forPick(source));
    },
  );

  it("counts a missing or unknown chosenFrom as search", async () => {
    await pick({});
    expect(recordedSources()).toEqual([["search"]]);
    choices.rows = [];
    await pick({ trackId: TRACK_B, chosenFrom: "albums" });
    expect(recordedSources()).toEqual([["search"]]);
  });

  it("keeps the record, source and date, when the same song is saved again the next day (a caption change)", async () => {
    await pick({ chosenFrom: "suggestion" });
    vi.setSystemTime(TOMORROW_TIME);
    expect(await pick({ chosenFrom: "search", caption: "Still this one" })).toEqual(expect.objectContaining({ url: "/" }));
    expect(picks.rows).toHaveLength(1);
    expect(picks.rows[0]?.caption).toBe("Still this one");
    expect(records()).toEqual(forPick("suggestion", TODAY));
  });

  it("replaces the record when a different song is saved, with the new source and date", async () => {
    await pick({ chosenFrom: "suggestion" });
    vi.setSystemTime(TOMORROW_TIME);
    await pick({ trackId: TRACK_B, chosenFrom: "playlist" });
    expect(picks.rows).toHaveLength(1);
    expect(picks.rows[0]?.spotify_track_id).toBe(TRACK_B);
    expect(records()).toEqual(forPick("playlist", TOMORROW));
  });

  it("records nothing when the pick isn't saved, and only the save that works", async () => {
    picks.failWrites({ code: "42501", message: "new row violates row-level security policy" });
    expect(await pick({ chosenFrom: "playlist" })).toEqual({
      error: "This week’s songs have just been revealed, so your pick wasn’t saved. Please choose again for next week.",
    });
    expect(choices.writes).toEqual([]);
    picks.failWrites(null);
    await pick({ chosenFrom: "suggestion" });
    expect(recordedSources()).toEqual([["suggestion"]]);
  });

  it("records nothing when the song can't be looked up or the caption is too long", async () => {
    services.getSong.mockRejectedValueOnce(new Error("Spotify down"));
    expect(await pick({ chosenFrom: "playlist" })).toEqual({ error: "Spotify isn’t responding right now. Please try again." });
    expect(await pick({ chosenFrom: "playlist", caption: "x".repeat(151) })).toEqual({
      error: "Please keep your caption to 150 characters or fewer.",
    });
    expect(choices.writes).toEqual([]);
    await pick({ chosenFrom: "playlist" });
    expect(recordedSources()).toEqual([["playlist"]]);
  });

  it("never puts where the song came from on the pick itself", async () => {
    await pick({ chosenFrom: "suggestion" });
    const stored = picks.rows[0] ?? {};
    expect(Object.keys(stored).some((column) => /chosen|source/i.test(column))).toBe(false);
    expect(Object.values(stored)).not.toContain("suggestion");
    expect(recordedSources()).toEqual([["suggestion"]]);
  });
});

describe("submitMixAnswer: where the song was chosen from", () => {
  it.each([["suggestion"], ["playlist"], ["search"]])(
    "records %s for the answer after it's saved, with the person and today's Brisbane date",
    async (source) => {
      expect(await answer({ chosenFrom: source })).toEqual({ saved: true });
      expect(answers.rows).toHaveLength(1);
      expect(answers.rows[0]?.user_id).toBe(testUser.id);
      expect(records()).toEqual(forAnswer(source));
    },
  );

  it("counts a missing or unknown chosenFrom as search", async () => {
    await answer({});
    expect(recordedSources()).toEqual([["search"]]);
    choices.rows = [];
    answers.rows = [];
    await answer({ chosenFrom: "<script>" });
    expect(recordedSources()).toEqual([["search"]]);
  });

  it("records nothing when the answer isn't saved, and only the save that works", async () => {
    answers.failWrites({ code: "23505", message: "duplicate key value violates unique constraint" });
    const refused = await answer({ chosenFrom: "playlist" });
    expect(refused).toEqual({ error: expect.any(String) });
    expect(choices.writes).toEqual([]);
    answers.failWrites(null);
    expect(await answer({ chosenFrom: "suggestion" })).toEqual({ saved: true });
    expect(recordedSources()).toEqual([["suggestion"]]);
  });

  it("records nothing when no song was chosen", async () => {
    expect(await answer({ trackId: "", chosenFrom: "playlist" })).toEqual({ error: "Please choose a song first." });
    expect(choices.writes).toEqual([]);
    await answer({ chosenFrom: "playlist" });
    expect(recordedSources()).toEqual([["playlist"]]);
  });

  it("never puts where the song came from on the answer itself", async () => {
    await answer({ chosenFrom: "playlist" });
    const stored = answers.rows[0] ?? {};
    expect(Object.keys(stored).some((column) => /chosen|source/i.test(column))).toBe(false);
    expect(Object.values(stored)).not.toContain("playlist");
    expect(recordedSources()).toEqual([["playlist"]]);
  });
});
