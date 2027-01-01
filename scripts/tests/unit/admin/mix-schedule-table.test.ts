// The prompt schedule's table (src/features/admin/mix-schedule-table.tsx), as
// it's first drawn in each status: its columns, dates, words, text box and
// buttons. (Typing, saving, confirming and the late-confirm sheet are checked
// by hand in the browser.)
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { MixScheduleWeek } from "@/features/admin/mix-schedule";
import { MixScheduleTable } from "@/features/admin/mix-schedule-table";
import { parse, rowsOf, wordsOf } from "./outline";
import { MONDAY, SATURDAY, scheduleRows, scheduleTables, WEDNESDAY, weeksWith } from "./schedule";

vi.mock("next/navigation", async () => (await import("./draw-page")).navigation);

const draw = (weeks: MixScheduleWeek[], now: number) => parse(renderToStaticMarkup(createElement(MixScheduleTable, { weeks, now })));
const firstRow = (changes: Partial<MixScheduleWeek>, now: number) => scheduleRows(draw(weeksWith({ 0: changes }), now))[0];

const WORDS = "A song for a long drive";

describe("the schedule's table", () => {
  it("has the columns Release date, Close date, Prompt and Status", () => {
    const tables = scheduleTables(draw(weeksWith(), WEDNESDAY));
    expect(tables).toHaveLength(1);
    expect(rowsOf(tables[0])[0].map(wordsOf).slice(0, 4)).toEqual(["Release date", "Close date", "Prompt", "Status"]);
  });

  it("has a row per week, soonest first, with when each opens and closes", () => {
    expect(scheduleRows(draw(weeksWith(), WEDNESDAY)).map((row) => [row.release, row.close])).toEqual([
      ["Tue 5 Jan, 12:00 am", "Fri 8 Jan, 11:59 pm"],
      ["Tue 12 Jan, 12:00 am", "Fri 15 Jan, 11:59 pm"],
      ["Tue 19 Jan, 12:00 am", "Fri 22 Jan, 11:59 pm"],
      ["Tue 26 Jan, 12:00 am", "Fri 29 Jan, 11:59 pm"],
      ["Tue 2 Feb, 12:00 am", "Fri 5 Feb, 11:59 pm"],
      ["Tue 9 Feb, 12:00 am", "Fri 12 Feb, 11:59 pm"],
      ["Tue 16 Feb, 12:00 am", "Fri 19 Feb, 11:59 pm"],
      ["Tue 23 Feb, 12:00 am", "Fri 26 Feb, 11:59 pm"],
      ["Tue 2 Mar, 12:00 am", "Fri 5 Mar, 11:59 pm"],
    ]);
  });

  it("shows a prompt's own times when it has them", () => {
    const row = firstRow({ opensAt: "2027-01-06T05:00:00+00:00", closesAt: "2027-01-06T05:10:00+00:00" }, WEDNESDAY);
    expect(row).toMatchObject({ release: "Wed 6 Jan, 3:00 pm", close: "Wed 6 Jan, 3:10 pm", status: "Confirmed" });
  });
});

describe("a draft's row", () => {
  it("has a text box with its words, labelled with its week", () => {
    const row = firstRow({ prompt: WORDS, confirmed: false }, MONDAY);
    expect(row).toMatchObject({ status: "Draft", box: { name: "Prompt for Tue 5 Jan", value: WORDS } });
  });

  it("has \"Save draft\", off until the words change, and \"Confirm\"", () => {
    expect(firstRow({ prompt: WORDS, confirmed: false }, MONDAY)).toMatchObject({ buttons: { "Save draft": "off", Confirm: "on" } });
  });

  it("has an empty box and \"Confirm\" off when nobody has written a prompt", () => {
    const row = firstRow({ prompt: null, confirmed: false }, MONDAY);
    expect(row).toMatchObject({ status: "Draft", box: { value: "" }, buttons: { "Save draft": "off", Confirm: "off" } });
  });

  it("can still be edited and confirmed after its Tuesday has started", () => {
    const row = firstRow({ prompt: WORDS, confirmed: false }, WEDNESDAY);
    expect(row).toMatchObject({ status: "Draft", box: { value: WORDS }, buttons: { "Save draft": "off", Confirm: "on" } });
  });

  it("labels each week's box with its own date", () => {
    const rows = scheduleRows(draw(weeksWith({ 1: { confirmed: false }, 4: { confirmed: false } }), WEDNESDAY));
    expect(rows.flatMap((row) => (row.box ? [row.box.name] : []))).toEqual(["Prompt for Tue 12 Jan", "Prompt for Tue 2 Feb"]);
  });
});

describe("a row that isn't a draft", () => {
  it("is read-only with only \"Back to draft\" once confirmed", () => {
    expect(firstRow({ prompt: WORDS }, MONDAY)).toMatchObject({ status: "Confirmed", box: null, prompt: expect.stringContaining(WORDS), buttons: { "Back to draft": "on" } });
    expect(Object.keys(firstRow({ prompt: WORDS }, MONDAY).buttons)).toEqual(["Back to draft"]);
  });

  it.each([
    ["Live", true, WEDNESDAY],
    ["Closed", true, SATURDAY],
    ["Missed", false, SATURDAY],
  ])("is read-only with no buttons when %s", (status, confirmed, now) => {
    const row = firstRow({ prompt: WORDS, confirmed }, now);
    expect(row).toMatchObject({ status, box: null, prompt: expect.stringContaining(WORDS) });
    expect(row.buttons).toEqual({});
  });

  it("is read-only when missed with no prompt at all", () => {
    const row = firstRow({ prompt: null, confirmed: false }, SATURDAY);
    expect(row).toMatchObject({ status: "Missed", box: null });
    expect(row.buttons).toEqual({});
  });
});
