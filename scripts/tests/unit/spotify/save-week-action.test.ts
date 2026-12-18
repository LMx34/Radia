// "Create in Spotify"'s server action (saveWeekToSpotify in
// src/features/spotify/actions.ts): it reads the sheet's form (revealAt, an
// optional groupId, name, visibility, one trackId per ticked song and an
// optional base64 cover), asks saveWeekFor to make the playlist as the
// signed-in person, and turns the outcome into the sheet's state: the new
// playlist's address (and whether its cover failed), or the message to show.
// Logged out, nothing is made.
//
// saveWeekFor (save-week-server.ts, tested on its own) is a stand-in here, so
// these tests check only what the action passes it and what it makes of
// each answer.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveWeekToSpotify, type SaveWeekState } from "@/features/spotify/actions";
import { signOut, testUser } from "../support/user";

const server = vi.hoisted(() => ({ saveWeekFor: vi.fn() }));
vi.mock("@/features/spotify/save-week-server", () => ({
  saveWeekFor: server.saveWeekFor,
  getWeekSaveStatus: vi.fn(async () => ({ kind: "hidden" })),
}));

const PREV = "2026-12-20T03:00:00.000Z";
const GROUP = "99999999-9999-4999-8999-999999999999";
const PLAYLIST_URL = "https://open.spotify.com/playlist/NewPlaylist00000000001";
const INITIAL: SaveWeekState = { saved: null, error: null };
const tid = (n: number) => `Trk${String(n).padStart(19, "0")}`;
const COVER = "/9j/4AAQSkZJRgABAQAAAQABAAD";

const MOVED_ON = "This week has moved on. Refresh to save the new week.";
const FAILED = "Couldn't save to Spotify. Please try again.";
const ENDED = "Your Spotify connection has ended. Connect it again in Settings.";
const CHOOSE = "Choose at least one song.";
const NAME_IT = "Give your playlist a name.";
const BAD_IMAGE = "That image couldn't be used. Try another.";
const COVER_FAILED = "Playlist made, but the cover couldn't be added.";

// Messages compared with curly and straight apostrophes alike.
const plain = (text: unknown) => (typeof text === "string" ? text.replace(/[‘’]/g, "'") : text);
const shown = (state: SaveWeekState | undefined) => ({ saved: state?.saved, error: plain(state?.error) });

// A form as the sheet sends it. `trackIds` become repeated trackId fields.
function form(fields: Record<string, string>, trackIds: string[] = [tid(1), tid(2)]) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  for (const id of trackIds) data.append("trackId", id);
  return data;
}

const BASIC = { revealAt: PREV, name: "Road trip", visibility: "private", cover: "" };

// The request saveWeekFor was given, the one time it was called.
function request() {
  expect(server.saveWeekFor).toHaveBeenCalledTimes(1);
  return server.saveWeekFor.mock.calls[0]?.[2];
}

beforeEach(() => {
  server.saveWeekFor.mockReset();
  server.saveWeekFor.mockResolvedValue({ kind: "ok", url: PLAYLIST_URL, coverFailed: false });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("saveWeekToSpotify: what it asks for", () => {
  it("makes the Feed's playlist for the signed-in person, with the reveal, name, privacy, ticked songs and no cover", async () => {
    await saveWeekToSpotify(INITIAL, form(BASIC, [tid(3), tid(1), tid(2)]));
    expect(server.saveWeekFor).toHaveBeenCalledTimes(1);
    expect(server.saveWeekFor).toHaveBeenCalledWith(
      testUser.id,
      { kind: "feed" },
      { revealAt: PREV, name: "Road trip", isPublic: false, trackIds: [tid(3), tid(1), tid(2)], cover: null },
    );
  });

  it("makes a group's playlist when the form names the group", async () => {
    await saveWeekToSpotify(INITIAL, form({ ...BASIC, groupId: GROUP }));
    expect(server.saveWeekFor).toHaveBeenCalledTimes(1);
    expect(server.saveWeekFor.mock.calls[0]?.[0]).toBe(testUser.id);
    expect(server.saveWeekFor.mock.calls[0]?.[1]).toEqual({ kind: "group", groupId: GROUP });
  });

  it("asks for a public playlist when visibility is public", async () => {
    await saveWeekToSpotify(INITIAL, form({ ...BASIC, visibility: "public" }));
    expect(request()).toMatchObject({ isPublic: true });
  });

  it.each([["private"], [""], ["yes"]])("asks for a private playlist when visibility is %j", async (visibility) => {
    await saveWeekToSpotify(INITIAL, form({ ...BASIC, visibility }));
    expect(request()).toMatchObject({ isPublic: false });
  });

  it("asks for a private playlist when the form has no visibility", async () => {
    const { visibility: _left, ...rest } = BASIC;
    void _left;
    await saveWeekToSpotify(INITIAL, form(rest));
    expect(request()).toMatchObject({ isPublic: false });
  });

  it("passes the cover when the form has one", async () => {
    await saveWeekToSpotify(INITIAL, form({ ...BASIC, cover: COVER }));
    expect(request()).toMatchObject({ cover: COVER });
  });

  it("passes no cover (null) when the cover field is empty or missing", async () => {
    await saveWeekToSpotify(INITIAL, form({ ...BASIC, cover: "" }));
    const { cover: _left, ...rest } = BASIC;
    void _left;
    await saveWeekToSpotify(INITIAL, form(rest));
    expect(server.saveWeekFor).toHaveBeenCalledTimes(2);
    expect(server.saveWeekFor.mock.calls.map((call) => (call[2] as { cover?: unknown } | undefined)?.cover)).toEqual([null, null]);
  });

  it("passes no songs when nothing was ticked", async () => {
    await saveWeekToSpotify(INITIAL, form(BASIC, []));
    expect(request()).toMatchObject({ trackIds: [] });
  });

  it("makes nothing for a logged-out visitor", async () => {
    signOut();
    const state = await saveWeekToSpotify(INITIAL, form(BASIC));
    expect(server.saveWeekFor).not.toHaveBeenCalled();
    expect(state?.saved).toBeNull();
  });
});

describe("saveWeekToSpotify: the sheet's state", () => {
  it("gives the new playlist's address, that the cover didn't fail, and no error", async () => {
    expect(await saveWeekToSpotify(INITIAL, form(BASIC))).toEqual({ saved: { url: PLAYLIST_URL, coverFailed: false }, error: null });
  });

  it("still gives the address when the playlist was made but its cover failed, saying so if it says anything", async () => {
    server.saveWeekFor.mockResolvedValue({ kind: "ok", url: PLAYLIST_URL, coverFailed: true });
    const state = await saveWeekToSpotify(INITIAL, form({ ...BASIC, cover: COVER }));
    expect(state?.saved).toEqual({ url: PLAYLIST_URL, coverFailed: true });
    expect([null, COVER_FAILED]).toContain(plain(state?.error));
  });

  it.each([
    ["stale", MOVED_ON],
    ["expired", ENDED],
    ["failed", FAILED],
    ["empty", CHOOSE],
    ["bad-name", NAME_IT],
    ["bad-cover", BAD_IMAGE],
  ])("gives no address and the right message when the answer is %s", async (kind, message) => {
    server.saveWeekFor.mockResolvedValue({ kind });
    expect(shown(await saveWeekToSpotify(INITIAL, form(BASIC)))).toEqual({ saved: null, error: message });
  });

  it.each([["hidden"], ["reconnect"]])("gives no address when the answer is %s", async (kind) => {
    server.saveWeekFor.mockResolvedValue({ kind });
    const state = await saveWeekToSpotify(INITIAL, form(BASIC));
    expect(state?.saved).toBeNull();
    expect(typeof state?.error === "string" || state?.error === null).toBe(true);
  });

  it("asks to try again, rather than throwing, when making the playlist throws", async () => {
    server.saveWeekFor.mockRejectedValue(new Error("boom"));
    expect(shown(await saveWeekToSpotify(INITIAL, form(BASIC)))).toEqual({ saved: null, error: FAILED });
  });
});
