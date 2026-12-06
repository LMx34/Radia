// Loading the Performance page's figures (src/features/admin/data.ts).
// loadPerformance(period) calls admin_timing_summary, admin_timing_daily and
// admin_timing_breakdown with the logged-in person's own client (never the
// secret key, so the database's own admin check applies), for the chosen
// period ending today in Brisbane, and throws if any call fails.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPerformance } from "@/features/admin/data";
import { fake } from "../support/fake-supabase";

// The secret-key client must never be used here: count any use of it.
const secretKey = vi.hoisted(() => ({ used: 0 }));
vi.mock("@/lib/supabase/admin", async () => {
  const { fake } = await import("../support/fake-supabase");
  return {
    createAdminClient: () => {
      secretKey.used += 1;
      return fake().client;
    },
  };
});

// 8pm on Saturday 5 December UTC is 6am on Sunday 6 December in Brisbane, so
// "today" is the 6th there although it's still the 5th in UTC.
const NOW = new Date("2026-12-05T20:00:00.000Z");
const KEY_KINDS = ["song-search", "preview-start", "people-search", "page-lcp"];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  secretKey.used = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

function answerEverything() {
  fake().answer("rpc:admin_timing_summary", { data: [] });
  fake().answer("rpc:admin_timing_daily", { data: [] });
  fake().answer("rpc:admin_timing_breakdown", { data: [] });
}

const dailyArgs = () => fake().callsFor("rpc:admin_timing_daily").map((call) => call.args[0]);
const breakdownKinds = () =>
  fake()
    .callsFor("rpc:admin_timing_breakdown")
    .map((call) => (call.args[0] as { p_kind?: unknown } | undefined)?.p_kind);

// Whether loadPerformance threw, without letting a resolved stub crash the test.
async function outcomeOf(period: 7 | 30 | 90) {
  return loadPerformance(period).then(
    (result) => ({ resolvedWith: result }),
    (thrown: unknown) => thrown,
  );
}

describe("loadPerformance", () => {
  it("calls admin_timing_summary, admin_timing_daily and admin_timing_breakdown with the person's own client", async () => {
    answerEverything();
    await loadPerformance(7);
    expect({
      summary: fake().wasCalled("rpc:admin_timing_summary"),
      daily: fake().wasCalled("rpc:admin_timing_daily"),
      breakdown: fake().wasCalled("rpc:admin_timing_breakdown"),
    }).toEqual({ summary: true, daily: true, breakdown: true });
  });

  it("never uses the secret key", async () => {
    answerEverything();
    await loadPerformance(30);
    expect(fake().wasCalled("rpc:admin_timing_daily")).toBe(true);
    expect(secretKey.used).toBe(0);
  });

  it("asks for each area's key action day by day over the last 7 days, ending today in Brisbane", async () => {
    answerEverything();
    await loadPerformance(7);
    const args = dailyArgs();
    for (const kind of KEY_KINDS) {
      expect(args).toContainEqual({ p_kind: kind, p_from: "2026-11-30", p_to: "2026-12-06" });
    }
  });

  it("covers the last 30 days for a 30-day period", async () => {
    answerEverything();
    await loadPerformance(30);
    const args = dailyArgs();
    for (const kind of KEY_KINDS) {
      expect(args).toContainEqual({ p_kind: kind, p_from: "2026-11-07", p_to: "2026-12-06" });
    }
  });

  it("covers the last 90 days for a 90-day period", async () => {
    answerEverything();
    await loadPerformance(90);
    const args = dailyArgs();
    for (const kind of KEY_KINDS) {
      expect(args).toContainEqual({ p_kind: kind, p_from: "2026-09-08", p_to: "2026-12-06" });
    }
  });

  it("asks for the previews' breakdown by provider and the page loads' breakdown by page", async () => {
    answerEverything();
    await loadPerformance(7);
    expect(breakdownKinds()).toEqual(expect.arrayContaining(["preview-start", "page-lcp"]));
  });

  it("throws when admin_timing_summary fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answerEverything();
    fake().answer("rpc:admin_timing_summary", { error: { code: "42501", message: "Admins only" } });
    const outcome = await outcomeOf(7);
    expect(outcome).toBeInstanceOf(Error);
    expect(fake().wasCalled("rpc:admin_timing_summary")).toBe(true);
  });

  it("throws when admin_timing_daily fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answerEverything();
    fake().answer("rpc:admin_timing_daily", { error: { code: "22023", message: "Unknown kind" } });
    const outcome = await outcomeOf(30);
    expect(outcome).toBeInstanceOf(Error);
    expect(fake().wasCalled("rpc:admin_timing_daily")).toBe(true);
  });

  it("throws when admin_timing_breakdown fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answerEverything();
    fake().answer("rpc:admin_timing_breakdown", { error: { code: "42501", message: "Admins only" } });
    const outcome = await outcomeOf(90);
    expect(outcome).toBeInstanceOf(Error);
    expect(fake().wasCalled("rpc:admin_timing_breakdown")).toBe(true);
  });
});
