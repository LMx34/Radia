// The timing kind for saving a week to Spotify
// (src/features/analytics/timings.ts): spotify-save-week-server, recorded on
// the server, taken like the other -server kinds, with "user" or a failure's
// reason as the detail.
import { describe, expect, it } from "vitest";
import { isTimingKind, parseTimingBatch, TIMING_KINDS } from "@/features/analytics/timings";

describe("the save-the-week timing kind", () => {
  it("is a timing kind", () => {
    expect(TIMING_KINDS).toContain("spotify-save-week-server");
    expect(isTimingKind("spotify-save-week-server")).toBe(true);
  });

  it("is accepted by parseTimingBatch with user or a failure's reason as the detail", () => {
    const events = [
      { kind: "spotify-save-week-server", ms: 1450, ok: true, detail: "user" },
      { kind: "spotify-save-week-server", ms: 900, ok: false, detail: "expired" },
      { kind: "spotify-save-week-server", ms: 610, ok: false, detail: "quota" },
      { kind: "spotify-save-week-server", ms: 700, ok: false, detail: "rate-limited" },
      { kind: "spotify-save-week-server", ms: 3000, ok: false, detail: "error" },
    ];
    expect(parseTimingBatch({ events })).toEqual(events);
  });
});
