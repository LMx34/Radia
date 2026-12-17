// The two new server timing kinds for suggestions and playlists from a
// person's own Spotify (src/features/analytics/timings.ts):
// spotify-suggestions-server and spotify-playlists-server, taken like the
// other -server kinds, with "user" or a failure's reason as the detail.
import { describe, expect, it } from "vitest";
import { isTimingKind, parseTimingBatch, TIMING_KINDS } from "@/features/analytics/timings";

describe("the suggestions and playlists timing kinds", () => {
  it("are both timing kinds", () => {
    expect(TIMING_KINDS).toContain("spotify-suggestions-server");
    expect(TIMING_KINDS).toContain("spotify-playlists-server");
    expect(isTimingKind("spotify-suggestions-server")).toBe(true);
    expect(isTimingKind("spotify-playlists-server")).toBe(true);
  });

  it("are accepted by parseTimingBatch with user or a failure's reason as the detail", () => {
    const events = [
      { kind: "spotify-suggestions-server", ms: 410, ok: true, detail: "user" },
      { kind: "spotify-suggestions-server", ms: 900, ok: false, detail: "quota" },
      { kind: "spotify-playlists-server", ms: 380, ok: true, detail: "user" },
      { kind: "spotify-playlists-server", ms: 1200, ok: false, detail: "rate-limited" },
      { kind: "spotify-playlists-server", ms: 60, ok: false, detail: "expired" },
      { kind: "spotify-suggestions-server", ms: 3000, ok: false, detail: "error" },
    ];
    expect(parseTimingBatch({ events })).toEqual(events);
  });
});
