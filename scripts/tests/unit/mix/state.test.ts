// Whether the Midweek Mix is open (src/features/mix/state.ts): open from the
// current prompt's opens_at until its closes_at, and closed otherwise (no
// prompt yet, a missing time, not opened yet, or closed). The CD on Home is
// rainbow while it's open and silver the rest of the time.
import { describe, expect, it } from "vitest";
import { mixState } from "@/features/mix/state";

// A moment in Brisbane time (UTC+10, no daylight saving), as milliseconds.
const brisbane = (local: string) => Date.parse(`${local}+10:00`);
// A time as the database gives it back.
const stored = (local: string) => new Date(brisbane(local)).toISOString().replace(".000Z", "+00:00");

// The prompt for Tuesday 15 December 2026, with the times the database fills
// in for a real prompt: Tuesday 00:00:00 to Friday 23:59:59, Brisbane time.
const DECEMBER_15 = { opens_at: stored("2026-12-15T00:00:00"), closes_at: stored("2026-12-18T23:59:59") };
const OPENS = Date.parse(DECEMBER_15.opens_at);
const CLOSES = Date.parse(DECEMBER_15.closes_at);

describe("the boundaries", () => {
  it("is open at exactly opens_at", () => {
    expect(mixState(DECEMBER_15, OPENS)).toBe("open");
  });

  it("is closed a millisecond before opens_at", () => {
    expect(mixState(DECEMBER_15, OPENS - 1)).toBe("closed");
  });

  it("is still open a millisecond before closes_at", () => {
    expect(mixState(DECEMBER_15, CLOSES - 1)).toBe("open");
  });

  it("is closed at exactly closes_at", () => {
    expect(mixState(DECEMBER_15, CLOSES)).toBe("closed");
  });

  it("is closed after closes_at", () => {
    expect(mixState(DECEMBER_15, CLOSES + 60_000)).toBe("closed");
  });
});

describe("with no prompt, or a time missing", () => {
  const midweek = brisbane("2026-12-16T12:00:00");

  it("is closed when no prompt has opened yet", () => {
    expect(mixState(null, midweek)).toBe("closed");
  });

  it("is closed when the prompt has no opens_at, even before its closes_at", () => {
    expect(mixState({ opens_at: null, closes_at: DECEMBER_15.closes_at }, midweek)).toBe("closed");
  });

  it("is closed when the prompt has no closes_at, even after its opens_at", () => {
    expect(mixState({ opens_at: DECEMBER_15.opens_at, closes_at: null }, midweek)).toBe("closed");
  });

  it("is closed when the prompt has neither time", () => {
    expect(mixState({ opens_at: null, closes_at: null }, midweek)).toBe("closed");
  });
});

// The spec's example says "open at Friday 23:59:59". The database sets
// closes_at to exactly Friday 23:59:59, and at exactly closes_at the mix is
// closed (see "the boundaries"), so Friday is checked at the last moment
// before then.
describe("in Brisbane time, for the prompt for Tuesday 15 December 2026", () => {
  it.each([
    ["Tuesday 00:00:00", "2026-12-15T00:00:00", "open"],
    ["Wednesday midday", "2026-12-16T12:00:00", "open"],
    ["Friday 00:00:00, after the old Thursday close", "2026-12-18T00:00:00", "open"],
    ["Friday 23:59:58.999, the last moment before it closes", "2026-12-18T23:59:58.999", "open"],
    ["Saturday 00:00:00", "2026-12-19T00:00:00", "closed"],
    ["the Monday before, 23:59:59", "2026-12-14T23:59:59", "closed"],
    ["the Monday before, 9am", "2026-12-14T09:00:00", "closed"],
  ])("%s: %s", (_label, local, expected) => {
    expect(mixState(DECEMBER_15, brisbane(local))).toBe(expected);
  });
});

describe("which prompt is current", () => {
  it("stays closed all week when this week's prompt wasn't added (last week's has closed)", () => {
    const lastWeek = { opens_at: stored("2026-12-08T00:00:00"), closes_at: stored("2026-12-11T23:59:59") };
    for (const local of ["2026-12-15T00:00:00", "2026-12-16T12:00:00", "2026-12-17T23:00:00"]) {
      expect(mixState(lastWeek, brisbane(local)), local).toBe("closed");
    }
  });

  it("follows a test prompt's own times, so it can be open on any day of the week", () => {
    const saturdayTest = { opens_at: stored("2026-12-19T15:00:00"), closes_at: stored("2026-12-19T15:10:00") };
    expect(mixState(saturdayTest, brisbane("2026-12-19T15:05:00"))).toBe("open");
    expect(mixState(saturdayTest, brisbane("2026-12-19T15:10:00"))).toBe("closed");
  });

  it("a test prompt that has closed stays closed, even while an older real prompt is still open", () => {
    const now = brisbane("2026-12-16T10:30:00");
    const wednesdayTest = { opens_at: stored("2026-12-16T10:00:00"), closes_at: stored("2026-12-16T10:10:00") };
    expect(mixState(DECEMBER_15, now)).toBe("open");
    expect(mixState(wednesdayTest, now)).toBe("closed");
  });
});
