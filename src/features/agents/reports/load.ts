import "server-only";
import { clientFor, type LoadAs } from "@/features/admin/data/call";
import type { ReportAction, ReportFigures, ReportWords } from "./shape";

// The weekly reports and their recommendations, loaded as the logged-in
// person, so the database checks that they're an admin. `asServer` is only
// for writing the next one.

export type ReportSummary = {
  revealDate: string;
  status: "writing" | "published" | "failed";
  headline: string | null;
  origin: "written" | "test" | "imported";
  publishedAt: string | null;
  // Why it isn't being written just now. Null while it is, and once it's published.
  problem: string | null;
};
export type Report = Omit<ReportSummary, "headline"> & { figures: ReportFigures | null; words: ReportWords | null; cents: number };

export type RecommendationStatus = "open" | "done" | "dropped";
export type Recommendation = {
  id: string;
  revealDate: string;
  action: ReportAction;
  status: RecommendationStatus;
  note: string | null;
  decidedBy: string | null; // null once their account is gone
  decidedAt: string | null;
};

// Newest first.
export async function loadReports(as?: LoadAs): Promise<ReportSummary[]> {
  const rows = (await rowsOf("the reports", "agent_list_reports", {}, as)) as (Row & { headline: string | null })[];
  return rows.map((row) => ({ ...summary(row), headline: row.headline }));
}

// The report for a reveal, or the latest published one without a date. Null
// if there isn't one.
export async function loadReport(revealDate: string | null, as?: LoadAs): Promise<Report | null> {
  const [row] = (await rowsOf("a report", "agent_read_report", { p_reveal_date: revealDate }, as)) as (Row & { figures: ReportFigures | null; words: ReportWords | null; microdollars: number })[];
  return row ? { ...summary(row), figures: row.figures, words: row.words, cents: row.microdollars / 10_000 } : null;
}

// A report's recommendations in order, or every report's without a date.
export async function loadRecommendations(revealDate: string | null, as?: LoadAs): Promise<Recommendation[]> {
  const rows = (await rowsOf("the recommendations", "agent_list_recommendations", { p_reveal_date: revealDate }, as)) as (ReportAction & {
    id: string; reveal_date: string; status: RecommendationStatus; note: string | null; decided_by_name: string | null; decided_at: string | null;
  })[];
  return rows.map(({ id, reveal_date, title, what, evidence, measure, check_on, area, effort, confidence, status, note, decided_by_name, decided_at }) => ({
    id, revealDate: reveal_date, action: { title, what, evidence, measure, check_on, area, effort, confidence }, status, note, decidedBy: decided_by_name, decidedAt: decided_at,
  }));
}

type Row = { reveal_date: string; status: ReportSummary["status"]; origin: ReportSummary["origin"]; published_at: string | null; problem: string | null };
const summary = (row: Row) => ({ revealDate: row.reveal_date, status: row.status, origin: row.origin, publishedAt: row.published_at, problem: row.problem });

// Only an error's code is logged, as its words could repeat a report's.
async function rowsOf(what: string, name: string, args: object, as?: LoadAs): Promise<unknown[]> {
  const { data, error } = await (await clientFor(as)).rpc(name as never, args as never);
  if (error) {
    console.error(`Loading ${what} failed:`, error.code);
    throw new Error(`Loading ${what} failed`);
  }
  return (data as unknown[] | null) ?? [];
}
