// The prompt schedule on the admin centre's Midweek Mix page
// (src/app/admin/mix/page.tsx): where it sits, that it and the figures each
// show without the other, the warnings at the top, and that only admins get it.
//
// Only the database (./database.ts), the admin check, next/link,
// next/navigation, Recharts (./recharts.ts) and the clock are stand-ins.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MixScheduleWeek } from "@/features/admin/mix-schedule";
import { database } from "./database";
import { drawPage } from "./draw-page";
import { MIX, PROMPT_IDS } from "./figures";
import { wordsOf } from "./outline";
import { asRow, scheduleRows, TUESDAYS, WEDNESDAY, weeksWith } from "./schedule";

const requireAdmin = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
vi.mock("@/features/admin/access", () => ({ requireAdmin }));
vi.mock("next/link", async () => ({ default: (await import("./draw-page")).Link }));
vi.mock("next/navigation", async () => (await import("./draw-page")).navigation);
vi.mock("recharts", async (importOriginal) => ({ ...(await importOriginal<object>()), ...(await import("./recharts")) }));

const { default: MixPage } = await import("@/app/admin/mix/page");

const DOWN = { code: "57014", message: "Too slow" };
const FIGURES_FAILED = "Couldn’t load the Midweek Mix figures. Please try again.";
const SCHEDULE_FAILED = /Couldn’t load [^.]*\bschedule\b[^.]*\. Please try again\./;
const THIS_WEEK = "This week’s mix hasn’t been released. Confirm a prompt to open it now.";
const NEXT_WEEK = "Next week’s prompt isn’t confirmed. It won’t be released on Tue 12 Jan unless it is.";
const DRAFT = { confirmed: false };

const plan = (changes: Record<number, Partial<MixScheduleWeek>> = {}) => database.answer("admin_mix_schedule", weeksWith(changes).map(asRow));

// Where some words are on the page, in reading order; fails if they aren't.
function placeOf(words: string, text: string): number {
  expect(words).toContain(text);
  return words.indexOf(text);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WEDNESDAY);
  vi.spyOn(console, "error").mockImplementation(() => {});
  requireAdmin.mockReset().mockResolvedValue({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
  database.reset();
  database.answers(MIX);
  plan();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the schedule on the page", () => {
  it("shows all nine weeks, as things stand now", async () => {
    plan({ 1: DRAFT });
    const rows = scheduleRows(await drawPage(MixPage));
    expect(rows.map((row) => row.status)).toEqual(["Live", "Draft", ...Array(7).fill("Confirmed")]);
    expect(rows[0].prompt).toContain(`Prompt of ${TUESDAYS[0]}`);
  });

  it("is titled \"Prompt schedule\" and sits just above the \"Per prompt\" table, after the charts", async () => {
    const words = wordsOf(await drawPage(MixPage));
    const title = placeOf(words, "Prompt schedule");
    expect(title).toBeGreaterThan(placeOf(words, "Answers by day"));
    expect(title).toBeLessThan(placeOf(words, `Prompt of ${TUESDAYS[8]}`));
    expect(placeOf(words, `Prompt of ${TUESDAYS[8]}`)).toBeLessThan(placeOf(words, "Reach: the average share"));
  });

  it("shows every week whichever prompt the dropdown is on", async () => {
    expect(scheduleRows(await drawPage(MixPage, { prompt: PROMPT_IDS[1] }))).toHaveLength(9);
  });

  it("shows when there are no past prompts yet", async () => {
    database.answer("admin_mix_prompts", []);
    const page = await drawPage(MixPage);
    expect(scheduleRows(page)).toHaveLength(9);
    expect(wordsOf(page)).toContain("No Midweek Mix prompts yet.");
  });

  it.each([
    ["the figures", "admin_mix_prompts", {}],
    ["the chosen prompt's hours", "admin_mix_timeline", { prompt: PROMPT_IDS[1] }],
  ])("shows when %s can't be loaded", async (_what, name, search) => {
    database.fail(name, DOWN);
    const page = await drawPage(MixPage, search);
    expect(scheduleRows(page)).toHaveLength(9);
    expect(wordsOf(page)).toContain(FIGURES_FAILED);
  });

  it("gives way to the usual message when only it can't be loaded, with the figures still there", async () => {
    database.fail("admin_mix_schedule", DOWN);
    const page = await drawPage(MixPage);
    const words = wordsOf(page);
    expect(words).toMatch(SCHEDULE_FAILED);
    expect(words).not.toContain(FIGURES_FAILED);
    expect(scheduleRows(page)).toEqual([]);
    const message = words.search(SCHEDULE_FAILED);
    expect(message).toBeGreaterThan(placeOf(words, "Answers by day"));
    expect(message).toBeLessThan(placeOf(words, "Reach: the average share"));
  });

  it("is loaded and shown only for an admin", async () => {
    expect(wordsOf(await drawPage(MixPage))).toContain(`Prompt of ${TUESDAYS[3]}`);
    database.reset();
    plan();
    requireAdmin.mockRejectedValue(new Error("notFound"));
    const page = await drawPage(MixPage).catch(() => null);
    expect(database.calls).toEqual([]);
    expect(page ? wordsOf(page) : "").not.toContain("Prompt of");
  });
});

describe("the warnings at the top of the page", () => {
  it("show both when this week and next week are drafts, above the figures", async () => {
    plan({ 0: DRAFT, 1: DRAFT });
    const words = wordsOf(await drawPage(MixPage));
    expect(placeOf(words, THIS_WEEK)).toBeLessThan(placeOf(words, NEXT_WEEK));
    expect(placeOf(words, NEXT_WEEK)).toBeLessThan(placeOf(words, "Submission rate"));
  });

  it("show only the one that applies", async () => {
    plan({ 0: DRAFT });
    const first = wordsOf(await drawPage(MixPage));
    expect(first).toContain(THIS_WEEK);
    expect(first).not.toContain("Next week’s prompt isn’t confirmed");
    plan({ 1: DRAFT });
    const second = wordsOf(await drawPage(MixPage));
    expect(second).toContain(NEXT_WEEK);
    expect(second).not.toContain("hasn’t been released");
  });

  it("show when there are no past prompts, and when the figures can't be loaded", async () => {
    plan({ 1: DRAFT });
    database.answer("admin_mix_prompts", []);
    expect(wordsOf(await drawPage(MixPage))).toContain(NEXT_WEEK);
    database.fail("admin_mix_prompts", DOWN);
    expect(wordsOf(await drawPage(MixPage))).toContain(NEXT_WEEK);
  });
});
