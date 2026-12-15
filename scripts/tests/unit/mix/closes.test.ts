// When the Midweek Mix closes (src/features/mix/closes.ts), in Brisbane
// time: deadlineLabel, on the prompt card, says "Submissions close Thursday
// night 11:59pm" (the whole weekday, 12-hour time without seconds, lowercase
// am/pm with no space, and "night" from 6pm) while `now` is before
// closes_at, and null from closes_at on, or with no closing time.
import { describe, expect, it, vi } from "vitest";
import { deadlineLabel } from "@/features/mix/closes";
import { brisbane, stored } from "./answer-kit";

// A real prompt: Tuesday 15 December 2026, closing Thursday 17 December at
// 23:59:59, Brisbane time.
const REAL_CLOSES = stored("2026-12-17T23:59:59");
const CLOSES_AT = Date.parse(REAL_CLOSES);

describe("the deadline on the pinned prompt (deadlineLabel)", () => {
  it("says \"Submissions close Thursday night 11:59pm\" for a real prompt, until a millisecond before it closes", () => {
    expect(deadlineLabel(REAL_CLOSES, brisbane("2026-12-15T00:00:00"))).toBe("Submissions close Thursday night 11:59pm");
    expect(deadlineLabel(REAL_CLOSES, CLOSES_AT - 1)).toBe("Submissions close Thursday night 11:59pm");
  });

  it("is null from the moment it closes, or with no closing time (the card then says \"Closed\")", () => {
    expect(deadlineLabel(REAL_CLOSES, CLOSES_AT)).toBeNull();
    expect(deadlineLabel(REAL_CLOSES, brisbane("2026-12-21T09:00:00"))).toBeNull();
    expect(deadlineLabel(null, brisbane("2026-12-16T12:00:00"))).toBeNull();
    expect(deadlineLabel("not a time", brisbane("2026-12-16T12:00:00"))).toBeNull();
  });

  it("is in Brisbane time whatever the server's own time zone", () => {
    for (const zone of ["UTC", "Europe/London", "America/Los_Angeles", "Asia/Kolkata"]) {
      vi.stubEnv("TZ", zone);
      expect(deadlineLabel(REAL_CLOSES, brisbane("2026-12-16T12:00:00")), zone).toBe("Submissions close Thursday night 11:59pm");
    }
  });

  it.each([
    ["2026-12-19T14:23:45", "Submissions close Saturday 2:23pm"],
    ["2026-12-19T17:59:00", "Submissions close Saturday 5:59pm"],
    ["2026-12-19T18:00:00", "Submissions close Saturday night 6:00pm"],
    ["2026-12-19T21:30:00", "Submissions close Saturday night 9:30pm"],
    ["2026-12-20T00:05:00", "Submissions close Sunday 12:05am"],
    ["2026-12-19T12:00:00", "Submissions close Saturday 12:00pm"],
  ])("a test prompt closing at %s (Brisbane): \"%s\" (\"night\" only from 6pm)", (closes, label) => {
    expect(deadlineLabel(stored(closes), brisbane("2026-12-19T09:00:00"))).toBe(label);
  });
});
