// Tapping "Radia" in Home's header (wordmarkTap in
// src/features/navigation/wordmark.ts): scrolled down by 1px or more, it
// scrolls back to the top; otherwise (at the top, including the iPhone's
// bounce, which can report a negative scroll) it refreshes Home, as pull to
// refresh does.
import { describe, expect, it } from "vitest";
import { wordmarkTap } from "@/features/navigation/wordmark";

describe("tapping Radia on Home", () => {
  it.each([
    ["at the very top", 0],
    ["bouncing past the top on an iPhone", -48],
    ["just past the top in the bounce", -0.5],
    ["scrolled less than 1px", 0.5],
    ["scrolled just under 1px", 0.99],
  ])("refreshes Home when %s (scrollY %s)", (_where, scrollY) => {
    expect(wordmarkTap(scrollY)).toBe("refresh");
  });

  it.each([
    ["scrolled exactly 1px", 1],
    ["scrolled a little", 1.5],
    ["scrolled well down", 640],
  ])("scrolls back to the top, without refreshing, when %s (scrollY %s)", (_where, scrollY) => {
    expect(wordmarkTap(scrollY)).toBe("scroll-to-top");
  });
});
