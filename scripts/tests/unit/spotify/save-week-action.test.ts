// The "Save to Spotify" button's server action (saveWeekToSpotify in
// src/features/spotify/actions.ts): it saves the week the form showed
// (revealAt) for the Feed, or for a group when the form has a groupId, as the
// signed-in person, and turns the outcome into the button's state: the saved
// playlist's address, or the message to show. Logged out, nothing is saved.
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

const MOVED_ON = "This week has moved on. Refresh to save the new week.";
const FAILED = "Couldn’t save to Spotify. Please try again.";
const ENDED = "Your Spotify connection has ended. Connect it again in Settings.";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(() => {
  server.saveWeekFor.mockReset();
  server.saveWeekFor.mockResolvedValue({ kind: "ok", url: PLAYLIST_URL, created: true });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("saveWeekToSpotify: what it saves", () => {
  it("saves the Feed's week for the signed-in person, with the reveal the form showed", async () => {
    await saveWeekToSpotify(INITIAL, form({ revealAt: PREV }));
    expect(server.saveWeekFor).toHaveBeenCalledTimes(1);
    expect(server.saveWeekFor).toHaveBeenCalledWith(testUser.id, { kind: "feed" }, PREV);
  });

  it("saves a group's week when the form names the group", async () => {
    await saveWeekToSpotify(INITIAL, form({ revealAt: PREV, groupId: GROUP }));
    expect(server.saveWeekFor).toHaveBeenCalledTimes(1);
    expect(server.saveWeekFor).toHaveBeenCalledWith(testUser.id, { kind: "group", groupId: GROUP }, PREV);
  });

  it("saves nothing for a logged-out visitor", async () => {
    signOut();
    const state = await saveWeekToSpotify(INITIAL, form({ revealAt: PREV }));
    expect(server.saveWeekFor).not.toHaveBeenCalled();
    expect(state).toMatchObject({ saved: null });
  });
});

describe("saveWeekToSpotify: the button's state", () => {
  it("gives the playlist's address and no error after a save that made a playlist", async () => {
    expect(await saveWeekToSpotify(INITIAL, form({ revealAt: PREV }))).toEqual({ saved: { url: PLAYLIST_URL }, error: null });
  });

  it("gives the same after a save that updated the remembered playlist", async () => {
    server.saveWeekFor.mockResolvedValue({ kind: "ok", url: PLAYLIST_URL, created: false });
    expect(await saveWeekToSpotify(INITIAL, form({ revealAt: PREV }))).toEqual({ saved: { url: PLAYLIST_URL }, error: null });
  });

  it("says the week has moved on when a reveal happened while the page was open", async () => {
    server.saveWeekFor.mockResolvedValue({ kind: "stale" });
    expect(await saveWeekToSpotify(INITIAL, form({ revealAt: PREV }))).toEqual({ saved: null, error: MOVED_ON });
  });

  it("asks to try again when Spotify failed", async () => {
    server.saveWeekFor.mockResolvedValue({ kind: "failed" });
    expect(await saveWeekToSpotify(INITIAL, form({ revealAt: PREV }))).toEqual({ saved: null, error: FAILED });
  });

  it("says the connection has ended when it can't give a token any more", async () => {
    server.saveWeekFor.mockResolvedValue({ kind: "expired" });
    expect(await saveWeekToSpotify(INITIAL, form({ revealAt: PREV }))).toEqual({ saved: null, error: ENDED });
  });

  it.each([["hidden"], ["reconnect"], ["empty"]])("saves nothing and gives no address when the answer is %s", async (kind) => {
    server.saveWeekFor.mockResolvedValue({ kind });
    const state = await saveWeekToSpotify(INITIAL, form({ revealAt: PREV }));
    expect(state).toMatchObject({ saved: null });
    expect(typeof state?.error === "string" || state?.error === null).toBe(true);
  });
});
