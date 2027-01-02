import { z } from "zod";
import { isDay } from "@/features/admin/dates";

// A weekly report's parts, and the checks it must pass before it's published.
// Pure.

const words = (what: string) => z.string().refine((text) => text.trim() !== "", "can't be blank").describe(what);
const level = z.enum(["High", "Medium", "Low"]);

// Snake case, as the database reads the actions' parts.
const ACTION = z.object({
  title: words("A few words"),
  what: words("What to do"),
  evidence: words("The figures behind it"),
  measure: words("How we'll know it worked, with a number").refine((text) => /\d/.test(text), "must have a number in it"),
  check_on: z.string().refine(isDay, "must be a date like 2027-01-17").describe("When to check the measure, a date like 2027-01-17"),
  area: z.enum(["Product", "Marketing", "Outreach"]),
  effort: level,
  confidence: level,
});
export type ReportAction = z.infer<typeof ACTION>;

const TABLE = z
  .object({
    title: words("What it shows"),
    columns: z.array(z.string()).min(1).max(6),
    rows: z.array(z.array(z.string())).max(10),
  })
  .refine(({ columns, rows }) => rows.every((row) => row.length === columns.length), "every row must have a cell for each column");

const insights = z.array(words("One insight")).max(4);

// What Claude writes.
export const REPORT_WORDS = z.object({
  headline: words("The week in one sentence"),
  summary: z.array(words("One point")).min(3).max(4),
  actions: z.array(ACTION).max(3),
  // What happened to each past recommendation.
  follow_ups: z.array(z.object({ title: words("The recommendation's title"), done: z.boolean(), outcome: words("How its measure turned out") })),
  insights: z.object({ retention: insights, engagement: insights, growth: insights }),
  tables: z.array(TABLE).max(3),
});
export type ReportWords = z.infer<typeof REPORT_WORDS>;

// What the app works out. Null is nothing to measure, or to compare with.
export type Compared<T> = { now: T | null; before: T | null };
export type ReportShare = { count: number; outOf: number };
export type ReportWeek = ReportShare & { revealDate: string };
export type ReportFigures = {
  headline: {
    picked: Compared<ReportShare>;
    pickedAgain: Compared<ReportShare>;
    dailyActive: Compared<number>; // the average day
    visits: Compared<number>;
    plays: Compared<number>;
    accounts: Compared<number>;
    newAccounts: Compared<number>;
  };
  // Oldest first.
  charts: { picked: ReportWeek[]; pickedAgain: ReportWeek[]; dailyActive: { day: string; people: number }[] };
  mixes: { opensOn: string; eligible: number; opened: number | null; answers: number }[];
};

// Whether a report may be published. The problems are for Claude to put right.
// `today` is the day it's written: each action is to be checked after it.
export function checkReport(given: unknown, today?: string): { ok: true; words: ReportWords } | { ok: false; problems: string[] } {
  const parsed = REPORT_WORDS.safeParse(given);
  if (!parsed.success) return { ok: false, problems: parsed.error.issues.map(({ path, message }) => `${path.join(".") || "The report"}: ${message}`) };
  const early = parsed.data.actions.flatMap(({ check_on }, index) => (today && check_on <= today ? [`actions.${index}.check_on: must be after today, ${today}`] : []));
  const wrong = textsIn(parsed.data).flatMap(([where, text]) => [
    ...(ANONYMOUS_ID.test(text) ? [`${where}: it has a person's or group's anonymous ID in it. Leave it out.`] : []),
    ...wrongPercentages(text).map((sum) => `${where}: “${sum}” doesn't add up. Work out the percentage again.`),
  ]);
  const problems = [...early, ...wrong];
  return problems.length > 0 ? { ok: false, problems } : { ok: true, words: parsed.data };
}

// Every text in a report, with where it is.
function textsIn(value: unknown, where = ""): [where: string, text: string][] {
  if (typeof value === "string") return [[where, value]];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, held]) => textsIn(held, where ? `${where}.${key}` : key));
}

// As the reporting views make them: 12 hex digits.
const ANONYMOUS_ID = /(?<![0-9a-z])(?=[a-f]*\d)[0-9a-f]{12}(?![0-9a-z])/i;

const COUNT = String.raw`(\d[\d,]*)\s+(?:out\s+)?of\s+(?:the\s+)?(\d[\d,]*)`;
const PERCENT = String.raw`(\d+(?:\.\d+)?)\s?(?:%|per\s?cent)`;
// "75% (30 of 40)" and "75%, 30 of 40", then "30 of 40 (75%)".
const PERCENT_FIRST = new RegExp(String.raw`${PERCENT}\s*[,(]\s*${COUNT}`, "gi");
const COUNT_FIRST = new RegExp(String.raw`${COUNT}\s*\(\s*${PERCENT}\s*\)`, "gi");

function wrongPercentages(text: string): string[] {
  const number = (digits: string) => Number(digits.replaceAll(",", ""));
  const found = [
    ...[...text.matchAll(PERCENT_FIRST)].map(([whole, percent, part, all]) => ({ whole, percent, part, all })),
    ...[...text.matchAll(COUNT_FIRST)].map(([whole, part, all, percent]) => ({ whole, percent, part, all })),
  ];
  return found.filter(({ percent, part, all }) => !(Math.abs(Number(percent) - (number(part) / number(all)) * 100) <= 1 + 1e-9)).map(({ whole }) => whole);
}
