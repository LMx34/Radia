// loadOverview's churn (src/features/admin/data.ts), for the Overview's
// "Churned" card: the figures from admin_churn as of the latest revealed week
// (`previous` from getRevealTimes), and the churned count as of the reveal
// 7 days before that. Both are asked for through the logged-in person's own
// client (never the secret key), and if either call fails, loadOverview
// throws, as it does for its other figures.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadOverview } from "@/features/admin/data";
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

// Thursday 24 December 2026, 3pm in Brisbane: the latest revealed week is
// Sunday 20 December (1pm Brisbane, 03:00 UTC), and the reveal 7 days before
// it is Sunday 13 December. The upcoming one is Sunday 27 December.
const THURSDAY = new Date("2026-12-24T05:00:00.000Z");
const LATEST_REVEAL = Date.parse("2026-12-20T03:00:00.000Z");
const WEEK_AGO_REVEAL = Date.parse("2026-12-13T03:00:00.000Z");
const UPCOMING_REVEAL = Date.parse("2026-12-27T03:00:00.000Z");

type ChurnRow = { ever_picked: number; active: number; at_risk: number; churned: number; came_back: number; watchers: number };
const FIRST: ChurnRow = { ever_picked: 12, active: 7, at_risk: 2, churned: 3, came_back: 1, watchers: 2 };
const SECOND: ChurnRow = { ever_picked: 11, active: 5, at_risk: 1, churned: 5, came_back: 0, watchers: 4 };

// The reveal each admin_churn call asked about (ms), in the order asked, or
// NaN for a call without a readable p_reveal_at.
function askedReveals(): number[] {
  return fake()
    .callsFor("rpc:admin_churn")
    .map((call) => {
      const args = call.args[0] as { p_reveal_at?: unknown } | undefined;
      return typeof args?.p_reveal_at === "string" ? Date.parse(args.p_reveal_at) : Number.NaN;
    });
}

// Whether loadOverview threw, without letting a resolved stub crash the test.
async function outcomeOfLoading(): Promise<"threw" | "resolved"> {
  return loadOverview("30").then(
    () => "resolved" as const,
    () => "threw" as const,
  );
}

describe("loadOverview's churn", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(THURSDAY);
    secretKey.used = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks admin_churn about the latest revealed week and the reveal 7 days before it, as ISO times", async () => {
    fake().answer("rpc:admin_churn", { data: [FIRST] }, { data: [SECOND] });
    await loadOverview("30");
    const calls = fake().callsFor("rpc:admin_churn");
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      const args = call.args[0] as { p_reveal_at?: unknown } | undefined;
      // An ISO 8601 time, such as "2026-12-20T03:00:00.000Z".
      expect(String(args?.p_reveal_at)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
    }
    expect([...askedReveals()].sort((a, b) => a - b)).toEqual([WEEK_AGO_REVEAL, LATEST_REVEAL]);
  });

  it("never asks about the upcoming reveal", async () => {
    fake().answer("rpc:admin_churn", { data: [FIRST] }, { data: [SECOND] });
    await loadOverview("30");
    const asked = askedReveals();
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((revealAt) => revealAt <= LATEST_REVEAL)).toBe(true);
    expect(asked).not.toContain(UPCOMING_REVEAL);
  });

  it("gives the latest revealed week's figures, with the churned count as of a week earlier", async () => {
    const rows = [FIRST, SECOND];
    fake().answer("rpc:admin_churn", { data: [FIRST] }, { data: [SECOND] });
    const overview = await loadOverview("30");
    // Each call gets the answers in the order it was asked.
    const asked = askedReveals();
    const latest = rows[asked.indexOf(LATEST_REVEAL)] ?? null;
    const weekAgo = rows[asked.indexOf(WEEK_AGO_REVEAL)] ?? null;
    expect(latest).not.toBeNull();
    expect(weekAgo).not.toBeNull();
    expect(overview.churn).toEqual({
      revealAt: LATEST_REVEAL,
      everPicked: latest?.ever_picked,
      active: latest?.active,
      atRisk: latest?.at_risk,
      churned: latest?.churned,
      cameBack: latest?.came_back,
      watchers: latest?.watchers,
      churnedWeekAgo: weekAgo?.churned,
    });
  });

  it("gives zeros when nobody has ever picked", async () => {
    const none: ChurnRow = { ever_picked: 0, active: 0, at_risk: 0, churned: 0, came_back: 0, watchers: 0 };
    fake().answer("rpc:admin_churn", { data: [none] });
    const overview = await loadOverview("30");
    expect(fake().callsFor("rpc:admin_churn")).toHaveLength(2);
    expect(overview.churn).toEqual({
      revealAt: LATEST_REVEAL,
      everPicked: 0,
      active: 0,
      atRisk: 0,
      churned: 0,
      cameBack: 0,
      watchers: 0,
      churnedWeekAgo: 0,
    });
  });

  it("uses the logged-in person's own client, never the secret key", async () => {
    fake().answer("rpc:admin_churn", { data: [FIRST] }, { data: [SECOND] });
    await loadOverview("30");
    expect(fake().callsFor("rpc:admin_churn")).toHaveLength(2);
    expect(secretKey.used).toBe(0);
  });

  it("throws when the first admin_churn call fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:admin_churn", { error: { code: "42501", message: "Admins only" } }, { data: [SECOND] });
    expect(await outcomeOfLoading()).toBe("threw");
    expect(fake().wasCalled("rpc:admin_churn")).toBe(true);
  });

  it("throws when the second admin_churn call fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:admin_churn", { data: [FIRST] }, { error: { code: "42501", message: "Admins only" } });
    expect(await outcomeOfLoading()).toBe("threw");
    expect(fake().callsFor("rpc:admin_churn")).toHaveLength(2);
  });
});
