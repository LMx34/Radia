// The Christmas season window (src/features/festive/season.ts): which days it
// covers in Brisbane time, and that the script the root layout runs marks
// <html> only during it.
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHRISTMAS_SEASON } from "@/config";
import { festiveScript, inSeason } from "@/features/festive/season";

// A moment in Brisbane (UTC+10, no daylight saving).
const brisbane = (iso: string) => Date.parse(`${iso}+10:00`);

describe("inSeason", () => {
  it("covers 1 December to 6 January, both days included", () => {
    expect(inSeason(brisbane("2026-12-01T00:00:00"), CHRISTMAS_SEASON)).toBe(true);
    expect(inSeason(brisbane("2026-12-25T12:00:00"), CHRISTMAS_SEASON)).toBe(true);
    expect(inSeason(brisbane("2027-01-01T00:00:00"), CHRISTMAS_SEASON)).toBe(true);
    expect(inSeason(brisbane("2027-01-06T23:59:59"), CHRISTMAS_SEASON)).toBe(true);
  });

  it("is off either side of it", () => {
    expect(inSeason(brisbane("2026-11-30T23:59:59"), CHRISTMAS_SEASON)).toBe(false);
    expect(inSeason(brisbane("2027-01-07T00:00:00"), CHRISTMAS_SEASON)).toBe(false);
    expect(inSeason(brisbane("2027-06-15T12:00:00"), CHRISTMAS_SEASON)).toBe(false);
  });

  it("goes by Brisbane's date, not UTC's", () => {
    // 30 November 15:00 UTC is already 1 December 01:00 in Brisbane.
    expect(inSeason(Date.parse("2026-11-30T15:00:00Z"), CHRISTMAS_SEASON)).toBe(true);
    // 6 January 14:00 UTC is 7 January 00:00 in Brisbane.
    expect(inSeason(Date.parse("2027-01-06T14:00:00Z"), CHRISTMAS_SEASON)).toBe(false);
  });

  it("handles a window inside one year", () => {
    const season = { from: "12-15", to: "12-31", timeZone: "Australia/Brisbane" };
    expect(inSeason(brisbane("2026-12-20T12:00:00"), season)).toBe(true);
    expect(inSeason(brisbane("2026-12-10T12:00:00"), season)).toBe(false);
    expect(inSeason(brisbane("2027-01-02T12:00:00"), season)).toBe(false);
  });
});

describe("festiveScript", () => {
  afterEach(() => vi.useRealTimers());

  // Runs the script against a pretend <html> at the given moment.
  function run(now: number): string | undefined {
    vi.useFakeTimers({ now });
    const attributes: Record<string, string> = {};
    const document = { documentElement: { setAttribute: (name: string, value: string) => (attributes[name] = value) } };
    new Function("document", festiveScript(CHRISTMAS_SEASON))(document);
    return attributes["data-festive"];
  }

  it("marks the page during the season", () => {
    expect(run(brisbane("2026-12-25T09:00:00"))).toBe("christmas");
  });

  it("leaves it alone out of season", () => {
    expect(run(brisbane("2027-03-01T09:00:00"))).toBeUndefined();
  });
});
