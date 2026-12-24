// loadOverview's weeklyPicks (src/features/admin/data.ts), for the Overview's
// "Submission rate per week" chart: every revealed Sunday reveal in the chosen
// period, oldest first, with how many picked out of the accounts that existed
// at that reveal (admin_pick_rate). Weeks nobody was eligible for are left
// out, and the upcoming reveal (not closed yet) is never in it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadOverview } from "@/features/admin/data";
import { fake } from "../support/fake-supabase";

// Thursday 24 December 2026, 3pm in Brisbane: the last reveal was Sunday
// 20 December (03:00 UTC), the next is Sunday 27 December.
const THURSDAY = new Date("2026-12-24T05:00:00.000Z");
const reveal = (day: string) => Date.parse(`${day}T03:00:00.000Z`);
const rate = (eligible: number, picked: number) => ({ data: [{ eligible, picked }] });

const pickRateArgs = () => fake().callsFor("rpc:admin_pick_rate").map((call) => (call.args[0] as { p_reveal_at: string }).p_reveal_at);

// admin_pick_rate is asked for the upcoming reveal, then the last one, then
// the seven before it, then any older ones the period needs, newest first.
function answerWeeks(...weeks: { data: { eligible: number; picked: number }[] }[]) {
  fake().answer("rpc:admin_pick_rate", ...weeks, rate(0, 0));
}

describe("loadOverview's weekly picks", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(THURSDAY);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives the revealed weeks of the last 30 days, oldest first, leaving out the upcoming one and empty weeks", async () => {
    answerWeeks(
      rate(9, 5), // upcoming, 27 Dec: not in the chart
      rate(8, 2), // 20 Dec
      rate(6, 4), // 13 Dec
      rate(3, 3), // 6 Dec
      rate(0, 0), // 29 Nov: nobody yet
    );
    const overview = await loadOverview("30");
    expect(overview.weeklyPicks).toEqual([
      { revealAt: reveal("2026-12-06"), eligible: 3, picked: 3 },
      { revealAt: reveal("2026-12-13"), eligible: 6, picked: 4 },
      { revealAt: reveal("2026-12-20"), eligible: 8, picked: 2 },
    ]);
  });

  it("leaves out reveals before the period starts", async () => {
    // Every week has people, but 22 Nov is before the 30 days (from 25 Nov).
    fake().answer("rpc:admin_pick_rate", rate(5, 1));
    const overview = await loadOverview("30");
    expect(overview.weeklyPicks.map((week) => week.revealAt)).toEqual(
      ["2026-11-29", "2026-12-06", "2026-12-13", "2026-12-20"].map(reveal),
    );
  });

  it("asks for the older reveals a 90-day period needs, back to its start", async () => {
    fake().answer("rpc:admin_pick_rate", rate(5, 1));
    const overview = await loadOverview("90");
    // From 26 September: 27 Sep to 20 Dec is 13 reveals.
    expect(overview.weeklyPicks).toHaveLength(13);
    expect(overview.weeklyPicks[0].revealAt).toBe(reveal("2026-09-27"));
    expect(overview.weeklyPicks.at(-1)?.revealAt).toBe(reveal("2026-12-20"));
    // The upcoming one, the latest 8, then 5 older ones: each asked once.
    const asked = pickRateArgs();
    expect(asked).toHaveLength(13 + 1);
    expect(new Set(asked).size).toBe(asked.length);
  });

  it("goes back to the first account for All", async () => {
    fake().answer("rpc:admin_users", {
      data: [
        { user_id: "a", display_name: "A", sign_up_method: "email", created_at: "2026-12-01T00:00:00.000Z" },
        { user_id: "b", display_name: "B", sign_up_method: "email", created_at: "2026-11-26T03:00:00.000Z" },
      ],
    });
    fake().answer("rpc:admin_pick_rate", rate(5, 1));
    const overview = await loadOverview("all");
    expect(overview.weeklyPicks.map((week) => week.revealAt)).toEqual(
      ["2026-11-29", "2026-12-06", "2026-12-13", "2026-12-20"].map(reveal),
    );
  });

  it("shows the last 26 revealed weeks at most, however far back All goes", async () => {
    fake().answer("rpc:admin_users", {
      data: [{ user_id: "a", display_name: "A", sign_up_method: "email", created_at: "2024-01-01T00:00:00.000Z" }],
    });
    fake().answer("rpc:admin_pick_rate", rate(5, 1));
    const overview = await loadOverview("all");
    expect(overview.weeklyPicks).toHaveLength(26);
    expect(overview.weeklyPicks.at(-1)?.revealAt).toBe(reveal("2026-12-20"));
    expect(pickRateArgs()).toHaveLength(26 + 1);
  });

  it("throws (so the page says it couldn't load the overview) when an older week fails", async () => {
    fake().answer("rpc:admin_pick_rate", ...Array.from({ length: 9 }, () => rate(5, 1)), { data: null, error: { message: "down" } });
    await expect(loadOverview("90")).rejects.toThrow(/earlier weeks' picks/);
  });
});
