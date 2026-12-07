// How far through a reveal's unveiling you've got on this device
// (src/features/reveal/progress.ts), so coming back to the Feed never seals
// posts you've already seen.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { REVEAL_PROGRESS_KEY, readRevealProgress, saveRevealProgress } from "@/features/reveal/progress";

const WEEK = 7 * 24 * 3_600_000;
const revealAt = Date.parse("2026-12-06T03:00:00Z");

function fakeStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, String(value)),
  };
}

describe("reveal progress", () => {
  let storage: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    storage = fakeStorage();
    vi.stubGlobal("window", { localStorage: storage });
  });

  it("is 0 before anything's unveiled", () => {
    expect(readRevealProgress(revealAt)).toBe(0);
  });

  it("remembers how many posts are unveiled for that reveal", () => {
    saveRevealProgress(revealAt, 3);
    expect(readRevealProgress(revealAt)).toBe(3);
    saveRevealProgress(revealAt, 5);
    expect(readRevealProgress(revealAt)).toBe(5);
  });

  it("starts again for the next reveal", () => {
    saveRevealProgress(revealAt, 3);
    expect(readRevealProgress(revealAt + WEEK)).toBe(0);
  });

  it("goes back to 0 for 'Replay the reveal'", () => {
    saveRevealProgress(revealAt, 4);
    saveRevealProgress(revealAt, 0);
    expect(readRevealProgress(revealAt)).toBe(0);
  });

  it("ignores a note it can't use", () => {
    for (const bad of [
      "not json",
      "null",
      JSON.stringify({ revealAt, shown: -2 }),
      JSON.stringify({ revealAt, shown: 1.5 }),
      JSON.stringify({ revealAt, shown: "3" }),
      JSON.stringify({ revealAt: String(revealAt), shown: 3 }),
    ]) {
      storage.setItem(REVEAL_PROGRESS_KEY, bad);
      expect(readRevealProgress(revealAt), bad).toBe(0);
    }
  });

  it("carries on quietly when storage isn't available (private browsing)", () => {
    const broken = () => {
      throw new Error("SecurityError");
    };
    vi.stubGlobal("window", { localStorage: { getItem: broken, setItem: broken } });
    expect(() => saveRevealProgress(revealAt, 2)).not.toThrow();
    expect(readRevealProgress(revealAt)).toBe(0);
  });
});
