// Connecting Spotify, whether Home asks (src/features/spotify/prompt.ts): only
// with the feature on, for someone not connected who hasn't chosen "Don't ask
// again", hasn't pressed "Not now" on this device in this open, and isn't
// being shown the first-run setup (which comes first).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SPOTIFY_SNOOZE_KEY, shouldShowSpotifyPrompt } from "@/features/spotify/prompt";

const asks = { enabled: true, connected: false, dismissed: false, snoozed: false, setupShowing: false };

describe("shouldShowSpotifyPrompt", () => {
  it("asks someone who isn't connected, with the feature on and nothing else in the way", () => {
    expect(shouldShowSpotifyPrompt(asks)).toBe(true);
  });

  it("never asks with the feature off", () => {
    expect(shouldShowSpotifyPrompt(asks)).toBe(true);
    expect(shouldShowSpotifyPrompt({ ...asks, enabled: false })).toBe(false);
  });

  it("never asks someone already connected", () => {
    expect(shouldShowSpotifyPrompt(asks)).toBe(true);
    expect(shouldShowSpotifyPrompt({ ...asks, connected: true })).toBe(false);
  });

  it("never asks someone who chose \"Don't ask again\"", () => {
    expect(shouldShowSpotifyPrompt(asks)).toBe(true);
    expect(shouldShowSpotifyPrompt({ ...asks, dismissed: true })).toBe(false);
  });

  it("doesn't ask again on a device where it was snoozed (\"Not now\")", () => {
    expect(shouldShowSpotifyPrompt(asks)).toBe(true);
    expect(shouldShowSpotifyPrompt({ ...asks, snoozed: true })).toBe(false);
  });

  it("stays away while the first-run setup is showing", () => {
    expect(shouldShowSpotifyPrompt(asks)).toBe(true);
    expect(shouldShowSpotifyPrompt({ ...asks, setupShowing: true })).toBe(false);
  });

  it("asks in that one case only, out of every combination", () => {
    const keys = ["enabled", "connected", "dismissed", "snoozed", "setupShowing"] as const;
    const shown: string[] = [];
    for (let bits = 0; bits < 32; bits += 1) {
      const input = Object.fromEntries(keys.map((key, at) => [key, Boolean(bits & (1 << at))])) as typeof asks;
      if (shouldShowSpotifyPrompt(input)) shown.push(JSON.stringify(input));
    }
    expect(shown).toEqual([JSON.stringify(asks)]);
  });
});

describe("the snooze", () => {
  it("is kept in sessionStorage under radia:spotify:snoozed", () => {
    expect(SPOTIFY_SNOOZE_KEY).toBe("radia:spotify:snoozed");
  });
});

describe("the file", () => {
  it("imports nothing, so test scripts can load it directly", () => {
    const source = readFileSync(fileURLToPath(new URL("../../../../src/features/spotify/prompt.ts", import.meta.url)), "utf8");
    expect(source).toContain("shouldShowSpotifyPrompt");
    expect(source).toContain("radia:spotify:snoozed");
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/\brequire\(|\bimport\(/);
  });
});
