// The Midweek Mix prompt schedule's pure workings
// (src/features/admin/mix-schedule.ts): each week's status, tidying and
// checking a prompt's words, writing a release or close date, and the page's
// warnings.
import { describe, expect, it } from "vitest";
import {
  checkMixPrompt,
  describeMixMoment,
  MAX_MIX_PROMPT_LENGTH,
  mixScheduleStatus,
  mixScheduleWarnings,
} from "@/features/admin/mix-schedule";
import { MONDAY, SATURDAY, week, WEDNESDAY, weeksWith } from "./schedule";

const OPENS = Date.parse("2027-01-05T00:00:00+10:00");
const CLOSES = Date.parse("2027-01-08T23:59:59+10:00");

describe("a week's status", () => {
  const confirmed = week("2027-01-05");
  const draft = week("2027-01-05", { confirmed: false });
  const empty = week("2027-01-05", { confirmed: false, prompt: null });

  it("is confirmed until the moment it opens, then live", () => {
    expect(mixScheduleStatus(confirmed, MONDAY)).toBe("confirmed");
    expect(mixScheduleStatus(confirmed, OPENS - 1)).toBe("confirmed");
    expect(mixScheduleStatus(confirmed, OPENS)).toBe("live");
  });

  it("is live until the moment it closes, then closed", () => {
    expect(mixScheduleStatus(confirmed, CLOSES - 1)).toBe("live");
    expect(mixScheduleStatus(confirmed, CLOSES)).toBe("closed");
    expect(mixScheduleStatus(confirmed, SATURDAY)).toBe("closed");
  });

  it("is a draft before its Tuesday and after it has started, until the moment it closes, then missed", () => {
    expect(mixScheduleStatus(draft, MONDAY)).toBe("draft");
    expect(mixScheduleStatus(draft, OPENS)).toBe("draft");
    expect(mixScheduleStatus(draft, CLOSES - 1)).toBe("draft");
    expect(mixScheduleStatus(draft, CLOSES)).toBe("missed");
  });

  it("is the same for a week nobody has written a prompt for", () => {
    expect(mixScheduleStatus(empty, MONDAY)).toBe("draft");
    expect(mixScheduleStatus(empty, WEDNESDAY)).toBe("draft");
    expect(mixScheduleStatus(empty, SATURDAY)).toBe("missed");
  });

  it("goes by the week's own times, not its date", () => {
    const own = { opensAt: "2027-01-06T05:00:00+00:00", closesAt: "2027-01-06T05:10:00+00:00" };
    expect(mixScheduleStatus(week("2027-01-05", own), WEDNESDAY)).toBe("confirmed");
    expect(mixScheduleStatus(week("2027-01-05", own), Date.parse(own.opensAt))).toBe("live");
    expect(mixScheduleStatus(week("2027-01-05", own), Date.parse(own.closesAt))).toBe("closed");
  });
});

describe("checking a prompt's words", () => {
  const REFUSED = { ok: false, error: expect.stringMatching(/\S/) };

  it("gives the words back trimmed", () => {
    expect(checkMixPrompt("  A song for a long drive \n")).toEqual({ ok: true, prompt: "A song for a long drive" });
  });

  it("turns a line break into a space", () => {
    expect(checkMixPrompt("A song for\na long drive")).toEqual({ ok: true, prompt: "A song for a long drive" });
  });

  it("leaves no line break of any kind", () => {
    for (const lineBreak of ["\r\n", "\r"]) {
      expect(checkMixPrompt(`A song for${lineBreak}a long drive`)).toEqual({ ok: true, prompt: expect.stringMatching(/^A song for +a long drive$/) });
    }
  });

  it.each([
    ["nothing", ""],
    ["only spaces", "   "],
    ["only line breaks and spaces", " \n \r\n "],
  ])("accepts %s as blank", (_what, words) => {
    expect(checkMixPrompt(words)).toEqual({ ok: true, prompt: "" });
  });

  it("accepts exactly 200 characters and refuses 201", () => {
    expect(MAX_MIX_PROMPT_LENGTH).toBe(200);
    expect(checkMixPrompt("a".repeat(200))).toEqual({ ok: true, prompt: "a".repeat(200) });
    expect(checkMixPrompt("a".repeat(201))).toEqual(REFUSED);
  });

  it("counts an emoji as one character", () => {
    expect(checkMixPrompt("😀".repeat(200))).toEqual({ ok: true, prompt: "😀".repeat(200) });
    expect(checkMixPrompt("😀".repeat(201))).toEqual(REFUSED);
  });

  it("counts the words as tidied, without the spaces around them", () => {
    expect(checkMixPrompt(`  ${"a".repeat(200)}\n`)).toEqual({ ok: true, prompt: "a".repeat(200) });
  });

  it.each<[string, unknown]>([
    ["undefined", undefined],
    ["null", null],
    ["a number", 7],
    ["an object", { prompt: "A song" }],
    ["a list", ["A song"]],
  ])("refuses %s, with an error", (_what, input) => {
    expect(checkMixPrompt(input)).toEqual(REFUSED);
  });
});

describe("writing a release or close date", () => {
  it("gives the day, date and time in Brisbane", () => {
    expect(describeMixMoment("2027-01-04T14:00:00+00:00")).toBe("Tue 5 Jan, 12:00 am");
    expect(describeMixMoment("2027-01-08T13:59:59+00:00")).toBe("Fri 8 Jan, 11:59 pm");
  });

  it("reads the same moment however it's written", () => {
    expect(describeMixMoment("2027-01-05T00:00:00+10:00")).toBe("Tue 5 Jan, 12:00 am");
    expect(describeMixMoment("2027-01-04T14:00:00.000Z")).toBe("Tue 5 Jan, 12:00 am");
  });

  it("writes midday and the afternoon on a 12-hour clock", () => {
    expect(describeMixMoment("2027-01-05T02:05:00Z")).toBe("Tue 5 Jan, 12:05 pm");
    expect(describeMixMoment("2027-01-05T05:10:00Z")).toBe("Tue 5 Jan, 3:10 pm");
  });
});

describe("the warnings", () => {
  const THIS_WEEK = "This week’s mix hasn’t been released. Confirm a prompt to open it now.";
  const NEXT_WEEK = "Next week’s prompt isn’t confirmed. It won’t be released on Tue 12 Jan unless it is.";
  const draft = { confirmed: false };

  it("say when this week is a draft", () => {
    expect(mixScheduleWarnings(weeksWith({ 0: draft }), WEDNESDAY)).toEqual([THIS_WEEK]);
    expect(mixScheduleWarnings(weeksWith({ 0: { confirmed: false, prompt: null } }), WEDNESDAY)).toEqual([THIS_WEEK]);
  });

  it("say when next week isn't confirmed, with its date", () => {
    expect(mixScheduleWarnings(weeksWith({ 1: draft }), WEDNESDAY)).toEqual([NEXT_WEEK]);
    expect(mixScheduleWarnings(weeksWith({ 1: { confirmed: false, prompt: null } }), WEDNESDAY)).toEqual([NEXT_WEEK]);
  });

  it("come this week's first when both apply, and not at all when neither does", () => {
    expect(mixScheduleWarnings(weeksWith({ 0: draft, 1: draft }), WEDNESDAY)).toEqual([THIS_WEEK, NEXT_WEEK]);
    expect(mixScheduleWarnings(weeksWith(), WEDNESDAY)).toEqual([]);
  });

  it("say nothing of this week once it has closed, but still warn about next week", () => {
    expect(mixScheduleWarnings(weeksWith({ 0: draft, 1: draft }), SATURDAY)).toEqual([NEXT_WEEK]);
  });

  it("say nothing of drafts further ahead", () => {
    expect(mixScheduleWarnings(weeksWith({ 1: draft, 2: draft, 8: draft }), WEDNESDAY)).toEqual([NEXT_WEEK]);
  });
});
