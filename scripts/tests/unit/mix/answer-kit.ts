// Shared by the tests for answering the Midweek Mix (run 3): Brisbane times,
// a prompt, an answer, people who have answered, and a way to make the
// pretend Supabase client answer a query the way Supabase would.
import type { MixAnswerer } from "@/lib/db/mix";
import type { Row } from "@/lib/db/types";
import type { SongDetailsData } from "@/lib/music/schema";
import type { FakeSupabase } from "../support/fake-supabase";
import { testUser } from "../support/user";

// A moment in Brisbane time (UTC+10, no daylight saving), as milliseconds.
export const brisbane = (local: string) => Date.parse(`${local}+10:00`);
// A Brisbane time as the database gives it back.
export const stored = (local: string) => new Date(brisbane(local)).toISOString().replace(".000Z", "+00:00");

// The prompt for Tuesday 15 December 2026, with the times the database fills
// in for a real prompt: Tuesday 00:00:00 to Thursday 23:59:59, Brisbane time.
export const PROMPT: Row<"mix_prompts"> = {
  id: "5b0c6a3e-1f2d-4c3b-9a8e-7d6c5b4a3f21",
  prompt: "A song for driving home at 2am",
  opens_on: "2026-12-15",
  opens_at: stored("2026-12-15T00:00:00"),
  closes_at: stored("2026-12-17T23:59:59"),
  created_at: "2026-12-10T01:00:00+00:00",
};

// While it's open, and once it has closed.
export const WEDNESDAY_NOON = brisbane("2026-12-16T12:00:00");
export const FRIDAY_MORNING = brisbane("2026-12-18T09:00:00");

export const TRACK_ID = "3n3Ppam7vgaVa1iaRUc9Lp";
export const ITUNES = "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/preview.m4a";
export const COVER = "https://i.scdn.co/image/big";

// A song's full details, as stored in `music`.
export const songData = (changes: Partial<SongDetailsData> = {}): SongDetailsData => ({
  v: 2,
  spotifyId: TRACK_ID,
  title: "Mr. Brightside",
  artists: ["The Killers"],
  album: "Hot Fuss",
  durationMs: 222_973,
  isrc: "USIR20400274",
  cover: { large: COVER, small: "https://i.scdn.co/image/small" },
  links: {
    spotify: `https://open.spotify.com/track/${TRACK_ID}`,
    appleMusic: "https://music.apple.com/au/album/hot-fuss/1?i=2",
    deezer: "https://www.deezer.com/track/3135556",
  },
  previews: { itunes: ITUNES, deezerId: "3135556" },
  explicit: false,
  ...changes,
});

export const ANSWER_ID = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";

// The signed-in person's answer to PROMPT.
export const answerRow = (changes: Partial<Row<"mix_answers">> = {}): Row<"mix_answers"> => ({
  id: ANSWER_ID,
  prompt_id: PROMPT.id,
  user_id: testUser.id,
  spotify_track_id: TRACK_ID,
  track_name: "Mr. Brightside",
  artist_name: "The Killers",
  album_name: "Hot Fuss",
  album_art_url: COVER,
  spotify_url: `https://open.spotify.com/track/${TRACK_ID}`,
  preview_url: ITUNES,
  album_colour: "#3a86ff",
  music: songData(),
  caption: "Windows down, volume up",
  created_at: "2026-12-16T01:00:00+00:00",
  updated_at: "2026-12-16T01:00:00+00:00",
  ...changes,
});

// Someone who has answered, as mix_answerers gives them. Photos are named
// face-N.jpg, so a test can find each one in the markup.
export const answerer = (n: number, name: string, photo = true): MixAnswerer => ({
  person_id: `0000000${n}-0000-4000-8000-00000000000${n}`,
  person_name: name,
  person_photo: photo ? `0000000${n}-0000-4000-8000-00000000000${n}/face-${n}.jpg` : null,
});

// Makes the pretend client answer each table query the way Supabase does for
// the rows a test queued (always as a list): the list itself, or, if that
// query asked for one row with maybeSingle() or single(), that row (null, or
// an error for single(), when there's none; an error when there are several).
// So a test doesn't fix which of these the code chose.
export function answerLikeSupabase(fake: FakeSupabase) {
  const client = fake.client as unknown as { from: (table: string) => Record<string, unknown> };
  const from = client.from;
  client.from = (table: string) => {
    const query = from(table);
    let wants: "many" | "maybe" | "one" = "many";
    for (const [method, mode] of [
      ["maybeSingle", "maybe"],
      ["single", "one"],
    ] as const) {
      const original = query[method] as (...args: unknown[]) => unknown;
      query[method] = (...args: unknown[]) => {
        wants = mode;
        return original(...args);
      };
    }
    type Result = { data: unknown; error: { code?: string; message: string } | null; count: number | null };
    const then = query.then as (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise<unknown>;
    query.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      then((result) => resolve(shaped(result as Result, wants)), reject);
    return query;
  };

  function shaped(result: { data: unknown; error: unknown; count: number | null }, wants: "many" | "maybe" | "one") {
    if (result.error || wants === "many") return result;
    const list = Array.isArray(result.data) ? result.data : result.data == null ? [] : [result.data];
    if (list.length > 1) return { data: null, error: { code: "PGRST116", message: "multiple rows returned" }, count: null };
    if (wants === "one" && list.length === 0) return { data: null, error: { code: "PGRST116", message: "no rows returned" }, count: null };
    return { ...result, data: list[0] ?? null };
  }
}

// What a promise rejected with, or undefined if it didn't reject.
export async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error;
  }
}
