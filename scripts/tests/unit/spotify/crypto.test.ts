// Connecting Spotify, sealing tokens (src/features/spotify/crypto.ts): tokens
// are stored encrypted with AES-256-GCM under SPOTIFY_TOKEN_KEY (32 bytes,
// base64), and anything tampered with, sealed under another key or not sealed
// at all opens to null.
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { openToken, sealToken } from "@/features/spotify/crypto";

const KEY = randomBytes(32).toString("base64");
const OTHER_KEY = randomBytes(32).toString("base64");
const TOKEN = "BQD8x7-access-token_with.odd~characters/and+plus=";

// Places well inside the sealed text where a character and the next one are
// both letters or digits, so changing it changes the bytes it stands for
// (whatever encoding and separators the sealed text uses).
function innerPositions(sealed: string): number[] {
  const positions: number[] = [];
  for (let at = 1; at < sealed.length - 2; at += 1) {
    if (/[A-Za-z0-9]/.test(sealed[at]) && /[A-Za-z0-9]/.test(sealed[at + 1]) && /[A-Za-z0-9]/.test(sealed[at - 1])) {
      positions.push(at);
    }
  }
  return positions;
}

const changeAt = (text: string, at: number) => text.slice(0, at) + (text[at] === "A" ? "B" : "A") + text.slice(at + 1);

describe("sealToken and openToken", () => {
  it("opens what it sealed, with the same key", () => {
    expect(openToken(sealToken(TOKEN, KEY), KEY)).toBe(TOKEN);
    expect(openToken(sealToken("x", KEY), KEY)).toBe("x");
  });

  it("never shows the token in what it stores", () => {
    const sealed = sealToken(TOKEN, KEY);
    expect(sealed.length).toBeGreaterThan(0);
    expect(sealed).not.toContain(TOKEN);
    expect(sealed).not.toContain("access-token");
    expect(openToken(sealed, KEY)).toBe(TOKEN);
  });

  it("seals the same token differently each time (a fresh nonce), and both open", () => {
    const first = sealToken(TOKEN, KEY);
    const second = sealToken(TOKEN, KEY);
    expect(first).not.toBe(second);
    expect(openToken(first, KEY)).toBe(TOKEN);
    expect(openToken(second, KEY)).toBe(TOKEN);
  });

  it("gives null with the wrong key (such as after SPOTIFY_TOKEN_KEY changes)", () => {
    const sealed = sealToken(TOKEN, KEY);
    expect(openToken(sealed, KEY)).toBe(TOKEN);
    expect(openToken(sealed, OTHER_KEY)).toBeNull();
  });

  it("gives null for a sealed token that's been tampered with", () => {
    const sealed = sealToken(TOKEN, KEY);
    expect(openToken(sealed, KEY)).toBe(TOKEN);
    const positions = innerPositions(sealed);
    expect(positions.length).toBeGreaterThan(10);
    const picks = [positions[0], positions[Math.floor(positions.length / 3)], positions[Math.floor(positions.length / 2)], positions.at(-1)!];
    for (const at of picks) {
      expect(openToken(changeAt(sealed, at), KEY), `changed at ${at}`).toBeNull();
    }
  });

  it("gives null for a cut-short sealed token", () => {
    const sealed = sealToken(TOKEN, KEY);
    expect(openToken(sealed, KEY)).toBe(TOKEN);
    expect(openToken(sealed.slice(0, Math.floor(sealed.length / 2)), KEY)).toBeNull();
  });

  it("gives null for something that was never sealed", () => {
    expect(openToken(sealToken(TOKEN, KEY), KEY)).toBe(TOKEN);
    for (const notSealed of ["", TOKEN, "not sealed", "a.b.c", "AAAA"]) {
      expect(openToken(notSealed, KEY), notSealed).toBeNull();
    }
  });
});
