// When the latest reveal was and the next is due (getRevealTimes in
// src/features/reveal/times.ts), including the dev server's test mode,
// which must never apply to the live site.
import { afterEach, describe, expect, it, vi } from "vitest";
import { REVEAL_SCHEDULE } from "@/config";
import { getRevealTimes } from "@/features/reveal/times";
import { weeklyTimesAround } from "@/features/reveal/weekly-time";

const NOW = Date.parse("2026-12-02T05:37:42.123Z");

function at(time: number) {
  vi.useFakeTimers();
  vi.setSystemTime(time);
}

afterEach(() => {
  vi.useRealTimers();
});

describe("getRevealTimes", () => {
  it("follows the weekly schedule normally", async () => {
    at(NOW);
    expect(await getRevealTimes()).toEqual({
      now: NOW,
      ...weeklyTimesAround(NOW, REVEAL_SCHEDULE),
      testEveryMinutes: null,
    });
  });

  it("is the Sunday 1pm Brisbane reveal either side of now", async () => {
    at(NOW);
    const { previous, next } = await getRevealTimes();
    expect(new Date(previous).toISOString()).toBe("2026-11-29T03:00:00.000Z");
    expect(new Date(next).toISOString()).toBe("2026-12-06T03:00:00.000Z");
  });

  it("in test mode, has a reveal every few minutes, on the minute", async () => {
    at(NOW);
    vi.stubEnv("DEV_REVEAL_EVERY_MINUTES", "3");
    const times = await getRevealTimes();
    expect(times.testEveryMinutes).toBe(3);
    expect(new Date(times.previous).toISOString()).toBe("2026-12-02T05:36:00.000Z");
    expect(new Date(times.next).toISOString()).toBe("2026-12-02T05:39:00.000Z");
  });

  it("ignores test mode on the live site", async () => {
    at(NOW);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_REVEAL_EVERY_MINUTES", "1");
    const times = await getRevealTimes();
    expect(times.testEveryMinutes).toBeNull();
    expect(times.next).toBe(weeklyTimesAround(NOW, REVEAL_SCHEDULE).next);
  });

  it("ignores test-mode settings that don't make sense", async () => {
    at(NOW);
    for (const value of ["0", "-5", "1.5", "abc", "", "1441"]) {
      vi.stubEnv("DEV_REVEAL_EVERY_MINUTES", value);
      expect((await getRevealTimes()).testEveryMinutes, value).toBeNull();
    }
    vi.stubEnv("DEV_REVEAL_EVERY_MINUTES", "1440");
    expect((await getRevealTimes()).testEveryMinutes).toBe(1440);
  });

  it("counts a reveal moment as already happened", async () => {
    const reveal = Date.parse("2026-12-06T03:00:00.000Z");
    at(reveal);
    const { previous, next } = await getRevealTimes();
    expect(previous).toBe(reveal);
    expect(next - previous).toBe(7 * 24 * 3_600_000);
  });
});
