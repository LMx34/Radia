// Stub for /feature radia-agents-reports: replaced by the implementation.
import { z } from "zod";

// What Claude writes. Snake case, as the database reads the actions' parts.
export type ReportAction = {
  title: string;
  what: string;
  evidence: string;
  measure: string;
  check_on: string; // a date, like 2027-01-17
  area: "Product" | "Marketing" | "Outreach";
  effort: "High" | "Medium" | "Low";
  confidence: "High" | "Medium" | "Low";
};
export type ReportWords = {
  headline: string;
  summary: string[];
  actions: ReportAction[];
  // What happened to each past recommendation: its title, whether it was done,
  // and how its measure turned out.
  follow_ups: { title: string; done: boolean; outcome: string }[];
  insights: { retention: string[]; engagement: string[]; growth: string[] };
  tables: { title: string; columns: string[]; rows: string[][] }[];
};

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
  charts: { picked: ReportWeek[]; pickedAgain: ReportWeek[]; dailyActive: { day: string; people: number }[] };
  mixes: { opensOn: string; eligible: number; opened: number | null; answers: number }[];
};

export const REPORT_WORDS: z.ZodType<ReportWords> = z.any();

export function checkReport(words: unknown): { ok: true; words: ReportWords } | { ok: false; problems: string[] } {
  void words;
  return { ok: false, problems: [] };
}
