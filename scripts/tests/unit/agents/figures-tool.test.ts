// get_figures (src/features/agents/tools.ts): each section of the admin
// centre's figures over 30 days, 90 days or all time, and that none of them
// says who anyone is, what they wrote or chose, or anything about the reveal
// still to come. The database is a pretend one; the figures' loaders are real.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MIX, NOTIFICATIONS, NOW, OVERVIEW, PERFORMANCE, picksFor, NEXT_REVEAL, LATEST_REVEAL, iso, USERS, userRow } from "../admin/figures";
import { database } from "./database";
import { watchLogs } from "./logs";
import { figures, sectionInput, type Period } from "./tools-kit";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

const SECTIONS = ["overview", "retention", "mix", "notifications", "performance", "golden_records", "feedback_ratings"];
const PERIODS: Period[] = ["30", "90", "all"];
const DRAFT = "A secret idea for February";

const prompt = (opensOn: string, answers: number) => ({
  ...MIX.admin_mix_prompts[2],
  prompt_id: `00000000-0000-4000-8000-0000000${String(answers).padStart(5, "0")}`,
  opens_on: opensOn,
  prompt: `The prompt of ${opensOn}`,
  opens_at: iso(Date.parse(`${opensOn}T00:00:00+10:00`)),
  closes_at: iso(Date.parse(`${opensOn}T00:00:00+10:00`) + 4 * 86_400_000 - 1000),
  answers,
});

beforeEach(() => {
  watchLogs();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW); // Wednesday 16 December 2026, midday in Brisbane
  database.reset();
  database.answers({
    ...PERFORMANCE,
    ...OVERVIEW,
    ...NOTIFICATIONS,
    admin_users: [...USERS, userRow({ display_name: "Wilhelmina", email: "wilhelmina@example.com" })],
    admin_retention_weeks: [
      { reveal_at: iso(LATEST_REVEAL), previous_picked: 518, picked_again: 415, new_accounts: 40, new_picked: 10, picked: 530, opened: 427, tracked_since: "2026-12-01T20:00:00.000Z" },
    ],
    admin_mix_prompts: [prompt("2026-08-04", 727), prompt("2026-10-06", 613), prompt("2026-12-08", 541)],
    admin_mix_schedule: [{ ...MIX.admin_mix_schedule[3], prompt: DRAFT, confirmed: false }],
    admin_golden_record_weeks: [],
    admin_daily_golden_records: [{ day: "2026-12-15", golden_records: 347 }],
    admin_golden_record_months: [{ this_month: 3311, last_month: 2958 }],
    admin_feedback_summary: [
      { responses: 612, enjoyment_count: 409, ease_count: 388, recommend_count: 277, enjoyment_average: 4.3, ease_average: 3.6, recommend_average: 7.9 },
    ],
    admin_feedback: [
      {
        id: "f0000001-0000-4000-8000-000000000000", user_id: "56565656-5656-4565-8565-565656565656", display_name: "Bartholomew",
        sent_at: "2026-12-10T15:05:00+00:00", enjoyment: 5, ease: 3, recommend: 8, improvement: "Lengthier previews", problem: "Search froze solid",
      },
    ],
  });
  return () => vi.useRealTimers();
});

const content = async (section: string, period: Period) => {
  const answer = await figures(section, period);
  expect(answer, `${section}, ${period}`).toEqual({ ok: true, content: expect.stringMatching(/\S/) });
  return answer.content;
};

it("offers the seven sections, and not the Users page", () => {
  expect([...sectionInput().values].sort()).toEqual([...SECTIONS].sort());
});

describe("each section", () => {
  it.each([
    ["overview", [/\b1,?284\b/, /\b34\b/]], // accounts, and people who have ever picked
    ["retention", [/\b415\b|\b80(\.1\d*)?\s?%/]], // picked again, of 518
    ["mix", [/\b541\b/]], // answers
    ["notifications", [/\b26\b/, /\b48\b/]], // confirmed, and people
    ["performance", [/\b720\b/, /\b1,?310\b/]], // the song search's p90 and p99
    ["golden_records", [/\b347\b/, /\b3,?311\b/]], // one day's, and this month's
    ["feedback_ratings", [/\b4\.3\b/, /\b3\.6\b/, /\b7\.9\b/, /\b612\b/]],
  ] as const)("gives its figures, for every period (%s)", async (section, expected) => {
    for (const period of PERIODS) {
      const given = await content(section, period);
      for (const figure of expected) expect(given, period).toMatch(figure);
      expect(given.length).toBeLessThanOrEqual(20_000);
    }
  });
});

describe("the period", () => {
  it.each([
    ["overview", "admin_daily_activity"],
    ["golden_records", "admin_daily_golden_records"],
  ])("is the last 30 or 90 Brisbane days, today included, or all time (%s)", async (section, name) => {
    for (const period of PERIODS) await content(section, period);
    expect(database.callsOf(name).map(({ args }) => [args.p_from ?? null, args.p_to])).toEqual([
      ["2026-11-17", "2026-12-16"],
      ["2026-09-18", "2026-12-16"],
      [null, "2026-12-16"],
    ]);
  });

  it("covers only the reveals in it (retention)", async () => {
    for (const period of PERIODS) await content("retention", period);
    // The reveals since 17 November, since 18 September, and the most the database gives.
    expect(database.callsOf("admin_retention_weeks").map(({ args }) => args.p_weeks)).toEqual([4, 13, 26]);
  });

  it("covers only the timings in it (performance)", async () => {
    await content("performance", "30");
    await content("performance", "90");
    const since = database.callsOf("admin_timing_summary").map(({ args }) => Date.parse(String(args.p_since)));
    expect(since).toEqual([Date.parse("2026-11-17T00:00:00+10:00"), Date.parse("2026-09-18T00:00:00+10:00")]);
  });

  it("covers only the Midweek Mixes in it (mix)", async () => {
    const answersIn = async (period: Period) => ((await content("mix", period)).match(/\b(727|613|541)\b/g) ?? []).sort();
    expect([...new Set(await answersIn("30"))]).toEqual(["541"]);
    expect([...new Set(await answersIn("90"))]).toEqual(["541", "613"]);
    expect([...new Set(await answersIn("all"))]).toEqual(["541", "613", "727"]);
  });
});

describe("what's left out", () => {
  it.each(SECTIONS)("names, emails, what people wrote, and prompts still to come (%s)", async (section) => {
    for (const period of PERIODS) {
      const given = await content(section, period);
      for (const secret of ["Zoë", "Wilhelmina", "example.com", "Bartholomew", "Lengthier previews", "froze solid", DRAFT]) {
        expect(given, `${section}, ${period}`).not.toContain(secret);
      }
    }
  });

  it.each(SECTIONS)("anything about the upcoming reveal: the answer's the same whoever has picked for it (%s)", async (section) => {
    const withUpcoming = async (eligible: number, picked: number) => {
      database.answer("admin_pick_rate", (args) => (Date.parse(String(args.p_reveal_at)) === NEXT_REVEAL ? [{ eligible, picked }] : picksFor(args)));
      return content(section, "30");
    };
    expect(await withUpcoming(41, 9)).toBe(await withUpcoming(1000, 777));
  });
});
