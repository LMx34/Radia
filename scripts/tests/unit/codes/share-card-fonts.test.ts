// Which names the invite card can draw with its own fonts
// (src/features/codes/share-card/font-coverage.ts). Anything else would make
// next/og fetch the missing characters from Google Fonts or a public emoji
// library while it draws, so the card draws the general heading instead.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SHARE_DESCRIPTION, inviteTitle } from "@/features/codes/invite-preview";
import { canDraw, charactersIn } from "@/features/codes/share-card/font-coverage";

const fontFile = (name: string) => readFileSync(new URL(`../../../../src/features/codes/share-card/${name}`, import.meta.url));
const heading = charactersIn(fontFile("Outfit-SemiBold.ttf"));

describe("the card's own fonts", () => {
  it("are read properly: the whole basic alphabet and digits are there", () => {
    const basics = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    expect(canDraw(basics, heading)).toBe(true);
    expect(heading.size).toBeGreaterThan(200);
  });

  it("draw every fixed word on the cards", () => {
    expect(canDraw(inviteTitle(null), heading)).toBe(true);
    expect(canDraw(" invited you to Radia", heading)).toBe(true);
    expect(canDraw("Join  on Radia", heading)).toBe(true);
    expect(canDraw(SHARE_DESCRIPTION, charactersIn(fontFile("Outfit-Regular.ttf")))).toBe(true);
    expect(canDraw("Radia", charactersIn(fontFile("Damion-Regular.ttf")))).toBe(true);
  });

  it("draw ordinary names, accents and punctuation included", () => {
    for (const name of ["Sam", "Mary-Jane O’Brien", "Zoë", "Björk", "François", "Łukasz", `<b>Tom & "Jerry"</b>`, "Sunday Club #2"]) {
      expect(canDraw(name, heading), name).toBe(true);
    }
  });

  it("don't have emoji, Chinese or Arabic, so those names get the general heading", () => {
    for (const name of ["Sam 🎧", "李小龙", "محمد علي"]) {
      expect(canDraw(name, heading), name).toBe(false);
    }
  });
});
