// Saving the first pick at the end of onboarding (saveFirstPick in
// src/features/pick/actions.ts): it saves exactly as savePick does, but says
// which reveal it was saved for instead of going Home, and marks onboarding
// as done. When something goes wrong, the messages are the normal picker's
// and onboarding's progress isn't touched.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveFirstPick, savePick } from "@/features/pick/actions";
import { SongDetails } from "@/lib/music/schema";
import { MusicError } from "@/lib/music/service";
import { fake } from "../support/fake-supabase";
import { signOut, testUser } from "../support/user";

const services = vi.hoisted(() => ({ getSong: vi.fn() }));
vi.mock("@/lib/music/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/service")>()),
  music: { getSong: services.getSong, search: vi.fn() },
}));
vi.mock("@/features/pick/album-art", () => ({ findAlbumColour: async () => "#3a86ff" }));

const REVEAL = Date.parse("2027-01-03T03:00:00Z");
const TRACK_ID = "3n3Ppam7vgaVa1iaRUc9Lp";
const DOWN = { code: "XX000", message: "down" };

function form(values: Record<string, string> = {}) {
  const data = new FormData();
  for (const [name, value] of Object.entries({ trackId: TRACK_ID, ...values })) data.set(name, value);
  return data;
}

const save = (values?: Record<string, string>) => saveFirstPick({}, form(values));
const upserts = () => fake().callsFor("table:picks").filter((call) => call.method === "upsert").map((call) => call.args);
const progress = () => fake().callsFor("rpc:set_my_preference").filter((call) => call.method === "rpc").map((call) => call.args[0]);

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2027-01-01T02:00:00Z"), toFake: ["Date"] });
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("No network in unit tests"))));
  vi.spyOn(console, "error").mockImplementation(() => {});
  services.getSong.mockImplementation(async (id: string) =>
    SongDetails.create({
      spotifyId: id,
      title: "Paper Lanterns",
      artists: ["The Made Ups", "Guest"],
      album: "Dusk",
      durationMs: 200_000,
      isrc: null,
      cover: { large: "https://i.scdn.co/image/big", small: "https://i.scdn.co/image/small" },
      links: { spotify: `https://open.spotify.com/track/${id}`, appleMusic: null, deezer: null },
      previews: { itunes: "https://audio-ssl.itunes.apple.com/p.m4a", deezerId: null },
      explicit: false,
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("saveFirstPick", () => {
  it("saves the pick and says which reveal it's for, instead of going Home", async () => {
    expect(await save({ caption: "Tune" })).toEqual({ savedFor: expect.stringMatching(/^Sunday 3 January\b.*\b1pm\b/) });
    expect(upserts()).toHaveLength(1);
    expect(upserts()[0][0]).toMatchObject({
      user_id: testUser.id,
      reveal_at: new Date(REVEAL).toISOString(),
      spotify_track_id: TRACK_ID,
      track_name: "Paper Lanterns",
      caption: "Tune",
    });
  });

  it("stores exactly what the normal picker would", async () => {
    await save({ caption: "  so \n\n good " });
    expect(upserts()).toHaveLength(1);
    await savePick({}, form({ caption: "  so \n\n good " })).catch(() => {}); // goes Home
    expect(upserts()).toHaveLength(2);
    expect(upserts()[0]).toEqual(upserts()[1]);
  });

  it("marks onboarding as done once the pick is saved, which the normal picker doesn't", async () => {
    await save();
    expect(progress()).toEqual([{ key: "onboarding", value: "done" }]);
    const keys = fake().calls.filter((call) => call.method === "upsert" || call.method === "rpc").map((call) => call.key);
    expect(keys.indexOf("table:picks")).toBeLessThan(keys.indexOf("rpc:set_my_preference"));
    await savePick({}, form()).catch(() => {});
    expect(progress()).toHaveLength(1);
  });

  it("still says it's saved when the progress can't be", async () => {
    fake().answer("rpc:set_my_preference", { error: DOWN });
    expect(await save()).toEqual({ savedFor: expect.stringContaining("Sunday 3 January") });
  });

  it("saves for the next reveal when one has happened since the question was asked", async () => {
    vi.setSystemTime(REVEAL);
    expect(await save()).toEqual({ savedFor: expect.stringMatching(/^Sunday 10 January\b.*\b1pm\b/) });
    expect(upserts()[0][0]).toMatchObject({ reveal_at: "2027-01-10T03:00:00.000Z" });
  });

  it("accepts a caption of 150 characters, counting an emoji as one, and refuses 151", async () => {
    expect(await save({ caption: "🎸".repeat(150) })).toEqual({ savedFor: expect.any(String) });
    expect(upserts()).toHaveLength(1);
    expect(progress()).toHaveLength(1);
    expect(await save({ caption: "a".repeat(151) })).toEqual({ error: "Please keep your caption to 150 characters or fewer." });
    expect(upserts()).toHaveLength(1);
    expect(progress()).toHaveLength(1);
  });

  it("says so when Spotify is down or has no such song, saving nothing", async () => {
    services.getSong.mockRejectedValueOnce(new MusicError("down"));
    expect(await save()).toEqual({ error: "Spotify isn’t responding right now. Please try again." });
    services.getSong.mockResolvedValueOnce(null);
    expect(await save({ trackId: "../me" })).toEqual({ error: "We couldn’t find that song on Spotify. Please choose another." });
    expect(upserts()).toEqual([]);
    expect(progress()).toEqual([]);
  });

  it("gives the normal picker's messages when the database refuses the pick, leaving the progress alone", async () => {
    fake().answer("table:picks", { data: null }, { error: DOWN });
    expect(await save()).toEqual({ error: "We couldn’t save your pick. Please try again." });
    fake().answer("table:picks", { data: null }, { error: { code: "42501", message: "row-level security" } });
    expect(await save()).toEqual({ error: expect.stringMatching(/just been revealed/) });
    expect(progress()).toEqual([]);
  });

  it("saves only as the logged-in person", async () => {
    expect(await save({ user_id: "someone-else", userId: "someone-else" })).toEqual({ savedFor: expect.any(String) });
    expect(upserts()[0][0]).toMatchObject({ user_id: testUser.id });
  });

  it("saves nothing when logged out", async () => {
    signOut();
    // Either sent to log in, as the normal picker does, or told it wasn't saved.
    const outcome = await save().then(
      (state) => state.error,
      (error: { url?: string }) => error.url,
    );
    expect(outcome).toEqual(expect.any(String));
    expect(upserts()).toEqual([]);
    expect(progress()).toEqual([]);
  });
});
