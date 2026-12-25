// The festive looks' dates (src/features/festive/season.ts): which theme is
// on for each day in Brisbane time, and that the script the root layout runs
// marks <html> with it, or leaves it alone.
import { afterEach, describe, expect, it, vi } from "vitest";
import { FESTIVE_SEASONS, FESTIVE_TIME_ZONE } from "@/config";
import { festiveScript, festiveTheme } from "@/features/festive/season";

// A moment in Brisbane (UTC+10, no daylight saving).
const brisbane = (iso: string) => Date.parse(`${iso}+10:00`);
const themeAt = (iso: string) => festiveTheme(brisbane(iso), FESTIVE_SEASONS, FESTIVE_TIME_ZONE);

describe("festiveTheme", () => {
  it("is Christmas from 1 to 29 December, both days included", () => {
    expect(themeAt("2026-12-01T00:00:00")).toBe("christmas");
    expect(themeAt("2026-12-25T12:00:00")).toBe("christmas");
    expect(themeAt("2026-12-29T23:59:59")).toBe("christmas");
  });

  it("is nothing on 30 and 31 December", () => {
    expect(themeAt("2026-12-30T00:00:00")).toBeNull();
    expect(themeAt("2026-12-31T23:59:59")).toBeNull();
  });

  it("is New Year from 1 to 3 January, both days included", () => {
    expect(themeAt("2027-01-01T00:00:00")).toBe("new-year");
    expect(themeAt("2027-01-02T12:00:00")).toBe("new-year");
    expect(themeAt("2027-01-03T23:59:59")).toBe("new-year");
  });

  it("is nothing the rest of the year", () => {
    expect(themeAt("2026-11-30T23:59:59")).toBeNull();
    expect(themeAt("2027-01-04T00:00:00")).toBeNull();
    expect(themeAt("2027-06-15T12:00:00")).toBeNull();
  });

  it("goes by Brisbane's date, not UTC's", () => {
    // 31 December 14:00 UTC is already 1 January 00:00 in Brisbane.
    expect(festiveTheme(Date.parse("2026-12-31T14:00:00Z"), FESTIVE_SEASONS, FESTIVE_TIME_ZONE)).toBe("new-year");
    // 29 December 14:00 UTC is 30 December 00:00 in Brisbane.
    expect(festiveTheme(Date.parse("2026-12-29T14:00:00Z"), FESTIVE_SEASONS, FESTIVE_TIME_ZONE)).toBeNull();
  });

  it("handles a window across New Year, and the first match wins", () => {
    const seasons = [
      { theme: "a", from: "12-20", to: "01-02" },
      { theme: "b", from: "01-01", to: "01-05" },
    ];
    expect(festiveTheme(brisbane("2026-12-25T12:00:00"), seasons, FESTIVE_TIME_ZONE)).toBe("a");
    expect(festiveTheme(brisbane("2027-01-01T12:00:00"), seasons, FESTIVE_TIME_ZONE)).toBe("a");
    expect(festiveTheme(brisbane("2027-01-04T12:00:00"), seasons, FESTIVE_TIME_ZONE)).toBe("b");
    expect(festiveTheme(brisbane("2027-01-06T12:00:00"), seasons, FESTIVE_TIME_ZONE)).toBeNull();
  });
});

describe("festiveScript", () => {
  afterEach(() => vi.useRealTimers());

  // A pretend page: <html>'s attributes, and Radia going off and back on
  // screen at a later moment.
  function page(iso: string) {
    vi.useFakeTimers({ now: brisbane(iso) });
    const attributes: Record<string, string> = {};
    const listeners: (() => void)[] = [];
    const document = {
      visibilityState: "visible",
      documentElement: {
        setAttribute: (name: string, value: string) => (attributes[name] = value),
        removeAttribute: (name: string) => delete attributes[name],
      },
      addEventListener: (type: string, listener: () => void) => {
        if (type === "visibilitychange") listeners.push(listener);
      },
    };
    new Function("document", festiveScript(FESTIVE_SEASONS, FESTIVE_TIME_ZONE))(document);
    return {
      theme: () => attributes["data-festive"],
      comeBackAt(later: string) {
        vi.setSystemTime(brisbane(later));
        document.visibilityState = "visible";
        for (const listener of listeners) listener();
      },
    };
  }
  const run = (iso: string) => page(iso).theme();

  it("marks the page with today's theme", () => {
    expect(run("2026-12-25T09:00:00")).toBe("christmas");
    expect(run("2027-01-01T09:00:00")).toBe("new-year");
  });

  it("leaves it alone out of season", () => {
    expect(run("2026-12-31T09:00:00")).toBeUndefined();
    expect(run("2027-03-01T09:00:00")).toBeUndefined();
  });

  it("checks again when Radia comes back on screen, across midnight", () => {
    const resumed = page("2026-12-31T22:00:00");
    expect(resumed.theme()).toBeUndefined();
    resumed.comeBackAt("2027-01-01T08:00:00");
    expect(resumed.theme()).toBe("new-year");
    resumed.comeBackAt("2027-01-04T08:00:00");
    expect(resumed.theme()).toBeUndefined();

    const christmas = page("2026-12-29T23:00:00");
    expect(christmas.theme()).toBe("christmas");
    christmas.comeBackAt("2026-12-30T09:00:00");
    expect(christmas.theme()).toBeUndefined();
  });
});
