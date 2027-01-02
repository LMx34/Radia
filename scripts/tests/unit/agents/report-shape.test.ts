// What a weekly report must be before it's published (checkReport in
// src/features/agents/reports/shape.ts): every part, within its limits, with
// no anonymous ID, and with percentages that match their counts.
import { describe, expect, it } from "vitest";
import "./pretend-claude";
import { checkReport, REPORT_WORDS, type ReportWords } from "@/features/agents/reports/shape";
import { action, goodWords } from "./report-store";

const times = <T>(count: number, value: T): T[] => Array.from({ length: count }, () => value);
const without = (object: object, key: string) => Object.fromEntries(Object.entries(object).filter(([name]) => name !== key));
const expectPublishable = (words: unknown) => expect(checkReport(words)).toEqual({ ok: true, words });
// Refused, each problem in words.
function expectRefused(words: unknown) {
  const result = checkReport(words);
  expect(result).toEqual({ ok: false, problems: expect.arrayContaining([expect.stringMatching(/\S/)]) });
}
const table = (columns: number, rows: number) => ({ title: "Picks", columns: times(columns, "People"), rows: times(rows, times(columns, "some")) });

describe("the parts of a report", () => {
  it("can be published when it has them all", () => {
    expectPublishable(goodWords());
  });

  it.each<[string, Partial<ReportWords>]>([
    ["4 summary points", { summary: times(4, "Steady.") }],
    ["no actions", { actions: [] }],
    ["3 actions", { actions: times(3, action()) }],
    ["4 insights in each section", { insights: { retention: times(4, "a"), engagement: times(4, "b"), growth: times(4, "c") } }],
    ["no insights in a section", { insights: { retention: [], engagement: ["b"], growth: [] } }],
    ["no tables", { tables: [] }],
    ["3 tables of 6 columns and 10 rows", { tables: times(3, table(6, 10)) }],
    ["something to say about a past recommendation", { follow_ups: [{ title: "Remind people", done: true, outcome: "12 more people picked." }] }],
  ])("can be %s", (_what, changes) => {
    expectPublishable(goodWords(changes));
  });

  it.each<[string, unknown]>([
    ["isn't a report at all", "A good week."],
    ["is nothing", null],
    ...["headline", "summary", "actions", "follow_ups", "insights", "tables"].map((part): [string, unknown] => [`has no ${part}`, without(goodWords(), part)]),
    ["has a blank headline", goodWords({ headline: "  " })],
    ["has 2 summary points", goodWords({ summary: times(2, "Steady.") })],
    ["has 5 summary points", goodWords({ summary: times(5, "Steady.") })],
    ["has 4 actions", goodWords({ actions: times(4, action()) })],
    ...(["retention", "engagement", "growth"] as const).flatMap((section): [string, unknown][] => [
      [`has 5 insights for ${section}`, goodWords({ insights: { ...goodWords().insights, [section]: times(5, "a") } })],
      [`has no list for ${section}`, { ...goodWords(), insights: without(goodWords().insights, section) }],
    ]),
    ["has 4 tables", goodWords({ tables: times(4, table(2, 2)) })],
    ["has a table of 7 columns", goodWords({ tables: [table(7, 2)] })],
    ["has a table of 11 rows", goodWords({ tables: [table(2, 11)] })],
  ])("is refused when it %s", (_what, words) => {
    expectPublishable(goodWords());
    expectRefused(words);
  });
});

describe("an action", () => {
  it.each<[string, object]>([
    ...["title", "what", "evidence", "measure", "check_on", "area", "effort", "confidence"].map((part): [string, object] => [`no ${part}`, without(action(), part)]),
    ["a measure without a number", action({ measure: "More people pick" })],
    ["a check date that isn't a date", action({ check_on: "in a fortnight" })],
    ["a check date that doesn't exist", action({ check_on: "2027-02-31" })],
    ["an area that isn't one of the three", { ...action(), area: "Sales" }],
    ["an effort that isn't High, Medium or Low", { ...action(), effort: "Huge" }],
    ["a confidence that isn't High, Medium or Low", { ...action(), confidence: "Certain" }],
  ])("is refused with %s", (_what, wrong) => {
    expectPublishable(goodWords());
    expectRefused({ ...goodWords(), actions: [action(), wrong] });
  });

  it("can be for Product, Marketing or Outreach, and High, Medium or Low", () => {
    expectPublishable(goodWords({ actions: [action({ area: "Product", effort: "High", confidence: "Low" }), action({ area: "Marketing", effort: "Medium", confidence: "High" }), action({ area: "Outreach", effort: "Low", confidence: "Medium" })] }));
  });
});

// The same words in each place a report can hold some.
const EVERYWHERE: [string, (words: string) => ReportWords][] = [
  ["the headline", (words) => goodWords({ headline: words })],
  ["the summary", (words) => goodWords({ summary: ["Steady.", "Steady.", words] })],
  ["an action's evidence", (words) => goodWords({ actions: [action({ evidence: words })] })],
  ["an action's measure", (words) => goodWords({ actions: [action({ measure: `1 more: ${words}` })] })],
  ["a past recommendation", (words) => goodWords({ follow_ups: [{ title: "Remind people", done: false, outcome: words }] })],
  ["an insight", (words) => goodWords({ insights: { ...goodWords().insights, growth: [words] } })],
  ["a table", (words) => goodWords({ tables: [{ title: "Picks", columns: ["People"], rows: [["some"], [words]] }] })],
];

describe("anonymous IDs", () => {
  it.each(EVERYWHERE)("are never published (%s)", (_where, put) => {
    expectPublishable(put("Someone picked every week."));
    expectRefused(put("The person 3fa9c01be77d picked every week."));
  });

  it("aren't mistaken for ordinary words, dates and numbers", () => {
    expectPublishable(goodWords({ summary: ["On 2027-01-03, 1,204 songs played.", "The facade decade added 20270103.", "See pull request #132."] }));
  });
});

describe("a percentage beside its count", () => {
  const right = ["75% (30 of 40)", "75%, 30 of 40", "30 of 40 (75%)"];
  const wrong = ["60% (30 of 40)", "60%, 30 of 40", "30 of 40 (60%)"];

  it.each(right.map((words, index) => [words, wrong[index]]))("must be right, written as “%s”", (good, bad) => {
    expectPublishable(goodWords({ headline: `This week ${good} picked.` }));
    expectRefused(goodWords({ headline: `This week ${bad} picked.` }));
  });

  it.each(EVERYWHERE)("is checked in %s", (_where, put) => {
    expectPublishable(put("Steady at 75% (30 of 40)."));
    expectRefused(put("Steady at 60% (30 of 40)."));
  });

  it("may be out by a point, and no more", () => {
    for (const words of ["67% (2 of 3)", "66% (2 of 3)", "66.7% (2 of 3)", "74% (30 of 40)", "76% (30 of 40)"]) expectPublishable(goodWords({ headline: words }));
    for (const words of ["73% (30 of 40)", "77% (30 of 40)", "64% (2 of 3)"]) expectRefused(goodWords({ headline: words }));
  });

  it("is checked each time there is one", () => {
    expectRefused(goodWords({ headline: "Up from 50% (20 of 40) to 90% (30 of 40)." }));
    expectPublishable(goodWords({ headline: "Up from 50% (20 of 40) to 75% (30 of 40)." }));
  });

  it("can stand alone", () => {
    expectPublishable(goodWords({ headline: "Picking rose 12% in a week." }));
  });
});

it("REPORT_WORDS takes a whole report and refuses part of one", () => {
  expect([goodWords(), without(goodWords(), "headline"), goodWords({ summary: [] })].map((words) => REPORT_WORDS.safeParse(words).success)).toEqual([true, false, false]);
});
