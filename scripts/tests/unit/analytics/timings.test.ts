// The timings the browser sends to /api/timings, checked by parseTimingBatch
// (src/features/analytics/timings.ts) before anything is stored. A batch is
// all or nothing: one bad event refuses the lot.
import { describe, expect, it } from "vitest";
import { MAX_TIMING_BATCH, MAX_TIMING_MS, parseTimingBatch, TIMING_KINDS } from "@/features/analytics/timings";

const KINDS = [
  "song-search",
  "people-search",
  "preview-start",
  "page-ttfb",
  "page-fcp",
  "page-lcp",
  "song-search-server",
  "people-search-server",
  "deezer-preview-server",
  "song-lookup-server",
  "spotify-suggestions-server",
  "spotify-playlists-server",
  "spotify-save-week-server",
];

const event = (changes: Record<string, unknown> = {}) => ({ kind: "song-search", ms: 420, ok: true, detail: null, ...changes });
const batch = (...events: unknown[]) => ({ events });

describe("parseTimingBatch", () => {
  it("knows exactly the thirteen kinds (with spotify-save-week-server), and accepts each of them", () => {
    expect([...TIMING_KINDS].sort()).toEqual([...KINDS].sort());
    const parsed = parseTimingBatch(batch(...KINDS.map((kind) => event({ kind }))));
    expect(parsed?.map((found) => found.kind)).toEqual(KINDS);
  });

  it("gives back the events as sent, in order", () => {
    const sent = [
      { kind: "page-lcp", ms: 1800, ok: true, detail: "home" },
      { kind: "preview-start", ms: 350, ok: false, detail: "deezer" },
      { kind: "people-search", ms: 90, ok: true, detail: null },
    ];
    expect(parseTimingBatch(batch(...sent))).toEqual(sent);
  });

  it("gives detail as null when it's missing", () => {
    expect(parseTimingBatch(batch({ kind: "song-search", ms: 300, ok: true }))).toEqual([
      { kind: "song-search", ms: 300, ok: true, detail: null },
    ]);
  });

  it("rounds ms to the nearest whole number", () => {
    expect(parseTimingBatch(batch(event({ ms: 12.6 }), event({ ms: 12.4 })))?.map((found) => found.ms)).toEqual([13, 12]);
  });

  it("accepts ms of 0 and 120 000, and refuses -1 and 120 001", () => {
    expect(MAX_TIMING_MS).toBe(120_000);
    expect(parseTimingBatch(batch(event({ ms: 0 }), event({ ms: 120_000 })))?.map((found) => found.ms)).toEqual([0, 120_000]);
    expect(parseTimingBatch(batch(event({ ms: -1 })))).toBeNull();
    expect(parseTimingBatch(batch(event({ ms: 120_001 })))).toBeNull();
  });

  it("refuses ms that isn't a finite number (NaN, Infinity, a string, missing)", () => {
    expect(parseTimingBatch(batch(event({ ms: 5 })))).toEqual([event({ ms: 5 })]);
    for (const ms of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "500", null, undefined]) {
      expect(parseTimingBatch(batch(event({ ms }))), String(ms)).toBeNull();
    }
  });

  it("takes 1 to 20 events, and refuses an empty batch or 21 events", () => {
    expect(MAX_TIMING_BATCH).toBe(20);
    expect(parseTimingBatch(batch(event()))).toHaveLength(1);
    expect(parseTimingBatch(batch(...Array.from({ length: 20 }, () => event())))).toHaveLength(20);
    expect(parseTimingBatch(batch())).toBeNull();
    expect(parseTimingBatch(batch(...Array.from({ length: 21 }, () => event())))).toBeNull();
  });

  it("refuses an unknown kind", () => {
    expect(parseTimingBatch(batch(event({ kind: "page-fcp" })))).toHaveLength(1);
    for (const kind of ["page-cls", "Song-search", "", 3, null, undefined]) {
      expect(parseTimingBatch(batch(event({ kind }))), String(kind)).toBeNull();
    }
  });

  it("refuses ok that isn't a boolean, or is missing", () => {
    expect(parseTimingBatch(batch(event({ ok: false })))).toEqual([event({ ok: false })]);
    for (const ok of ["true", 1, 0, null, undefined]) {
      expect(parseTimingBatch(batch(event({ ok }))), String(ok)).toBeNull();
    }
  });

  it("accepts a detail of 1 to 32 lower-case letters, digits and dashes", () => {
    expect(
      parseTimingBatch(batch(event({ detail: "a" }), event({ detail: "itunes" }), event({ detail: "page-2" }), event({ detail: "x".repeat(32) })))?.map(
        (found) => found.detail,
      ),
    ).toEqual(["a", "itunes", "page-2", "x".repeat(32)]);
  });

  it("refuses a detail that's empty, 33 characters, upper case, has a space or isn't text", () => {
    expect(parseTimingBatch(batch(event({ detail: "home" })))).toHaveLength(1);
    for (const detail of ["", "x".repeat(33), "Home", "HOME", "my page", "home!", "home_page", 7, true]) {
      expect(parseTimingBatch(batch(event({ detail }))), String(detail)).toBeNull();
    }
  });

  it("refuses the whole batch when one event is wrong, never part of it", () => {
    expect(parseTimingBatch(batch(event(), event()))).toHaveLength(2);
    expect(parseTimingBatch(batch(event(), event({ ms: -1 }), event()))).toBeNull();
    expect(parseTimingBatch(batch(event(), "not an event"))).toBeNull();
    expect(parseTimingBatch(batch(event(), null))).toBeNull();
  });

  it("refuses a body that isn't { events: [...] }", () => {
    expect(parseTimingBatch({ events: [event()] })).toHaveLength(1);
    for (const body of [null, undefined, [event()], {}, { events: null }, { events: event() }, { events: "[]" }, "events", 3]) {
      expect(parseTimingBatch(body), JSON.stringify(body) ?? "undefined").toBeNull();
    }
  });
});
