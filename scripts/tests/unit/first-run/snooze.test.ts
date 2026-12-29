// How long the first-run setup stays away after it's put off
// (src/features/first-run/memory.ts): "Maybe later" on the notifications step
// lasts under 1 hour, "Not now" on the Add to Home Screen step under 12, and
// either ends sooner if Radia is closed and reopened (its sessionStorage goes).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { snooze, SNOOZE_KEY, snoozedNow } from "@/features/first-run/memory";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = Date.parse("2026-12-30T02:00:00Z");

let session: Map<string, string>;

beforeEach(() => {
  session = new Map();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => session.get(key) ?? null,
    setItem: (key: string, value: string) => void session.set(key, String(value)),
    removeItem: (key: string) => void session.delete(key),
  });
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("snoozedNow", () => {
  it("hides the notifications step for under an hour: exactly 1 hour is over", () => {
    snooze();
    expect(snoozedNow(NOW, "notifications")).toBe(true);
    expect(snoozedNow(NOW + HOUR - 1, "notifications")).toBe(true);
    expect(snoozedNow(NOW + HOUR, "notifications")).toBe(false);
    expect(snoozedNow(NOW + 11 * HOUR, "notifications")).toBe(false);
  });

  it("still hides the Add to Home Screen step for under 12 hours", () => {
    snooze();
    expect(snoozedNow(NOW + HOUR, "home-screen")).toBe(true);
    expect(snoozedNow(NOW + 12 * HOUR - 1, "home-screen")).toBe(true);
    expect(snoozedNow(NOW + 12 * HOUR, "home-screen")).toBe(false);
    // The notifications step came back long before.
    expect(snoozedNow(NOW + 12 * HOUR - 1, "notifications")).toBe(false);
  });

  it("starts the hour again when it's put off again", () => {
    snooze();
    expect(snoozedNow(NOW + 90 * MINUTE, "notifications")).toBe(false);
    vi.setSystemTime(NOW + 90 * MINUTE);
    snooze();
    expect(snoozedNow(NOW + 90 * MINUTE + HOUR - 1, "notifications")).toBe(true);
    expect(snoozedNow(NOW + 90 * MINUTE + HOUR, "notifications")).toBe(false);
  });

  it("comes back sooner once Radia is closed and reopened", () => {
    snooze();
    expect([...session.keys()]).toEqual([SNOOZE_KEY]);
    expect(snoozedNow(NOW + 5 * MINUTE, "notifications")).toBe(true);
    expect(snoozedNow(NOW + HOUR, "notifications")).toBe(false);
    session.clear();
    expect(snoozedNow(NOW + 5 * MINUTE, "notifications")).toBe(false);
    expect(snoozedNow(NOW + 5 * MINUTE, "home-screen")).toBe(false);
  });
});
