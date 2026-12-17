// The new song-lookup-server kind (src/features/analytics/timings.ts), taken
// like the other -server kinds, and startServerTiming's detail
// (src/features/analytics/server-timing.ts): the function it returns takes
// an optional detail, stored with the timing after the answer has gone.
import { describe, expect, it, vi } from "vitest";
import { isTimingKind, parseTimingBatch, TIMING_KINDS, type TimingKind } from "@/features/analytics/timings";
import { startServerTiming } from "@/features/analytics/server-timing";
import { fake } from "../support/fake-supabase";
import { runAfter } from "../support/next";

// The new kind (a plain string until TIMING_KINDS lists it).
const LOOKUP_KIND = "song-lookup-server" as TimingKind;

type TimingEvent = { kind: string; ms: number; ok: boolean; detail: string | null };

async function recorded() {
  await runAfter();
  return fake()
    .callsFor("rpc:record_timings")
    .flatMap((call) => (call.args[0] as { p_events: TimingEvent[] }).p_events)
    .map(({ kind, ok, detail }) => ({ kind, ok, detail }));
}

describe("song-lookup-server", () => {
  it("is one of the timing kinds", () => {
    expect(TIMING_KINDS).toContain("song-lookup-server");
    expect(isTimingKind("song-lookup-server")).toBe(true);
  });

  it("is accepted by parseTimingBatch with a source detail, like the other -server kinds", () => {
    expect(
      parseTimingBatch({
        events: [
          { kind: "song-lookup-server", ms: 640, ok: true, detail: "user" },
          { kind: "song-lookup-server", ms: 2100, ok: false, detail: "app-rate-limited" },
          { kind: "song-search-server", ms: 300, ok: false, detail: "user-expired" },
        ],
      }),
    ).toEqual([
      { kind: "song-lookup-server", ms: 640, ok: true, detail: "user" },
      { kind: "song-lookup-server", ms: 2100, ok: false, detail: "app-rate-limited" },
      { kind: "song-search-server", ms: 300, ok: false, detail: "user-expired" },
    ]);
  });
});

describe("startServerTiming with a detail", () => {
  it("records the detail it's given, after the answer has gone", async () => {
    const finished = startServerTiming(LOOKUP_KIND);
    await finished(false, "user-quota");
    expect(fake().wasCalled("rpc:record_timings")).toBe(false);
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: false, detail: "user-quota" }]);
  });

  it("records null without a detail, as today", async () => {
    await startServerTiming("song-search-server")(true, "app");
    await startServerTiming("people-search-server")(true);
    await startServerTiming("deezer-preview-server")(true, null);
    expect(await recorded()).toEqual([
      { kind: "song-search-server", ok: true, detail: "app" },
      { kind: "people-search-server", ok: true, detail: null },
      { kind: "deezer-preview-server", ok: true, detail: null },
    ]);
  });

  it("only logs a failure to record it", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:record_timings", { error: { code: "54000", message: "too many timings" } });
    await startServerTiming(LOOKUP_KIND)(true, "user");
    expect(await recorded()).toEqual([{ kind: "song-lookup-server", ok: true, detail: "user" }]);
    expect(errors).toHaveBeenCalled();
  });
});
