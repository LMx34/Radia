// A pretend database that keeps weekly reports and their recommendations the
// way the real functions do (the spec's "Database"), on top of ./chat-store.ts,
// with Radia's figures from ./report-world.ts. The real functions are checked
// in scripts/tests/database/rules.mjs.
//
//   vi.mock("@/lib/supabase/server", () => import("./database"));
//   vi.mock("@/lib/supabase/admin", () => import("./database"));
//   beforeEach(() => reports.reset());
import { expect, vi } from "vitest";
import { AGENT_TOOLS } from "@/features/agents/tools";
import type { ReportAction, ReportFigures, ReportWords } from "@/features/agents/reports/shape";
import { userState } from "../support/user";
import { ME, OTHER, store } from "./chat-store";
import { database, type Client, type Result } from "./database";
import { blocksOf, lookUp, text, toolUse, type Message, type Reply, type Request } from "./pretend-claude";
import { fillWorld, LAST_REVEAL_DATE, REVEAL_DATE } from "./report-world";
import { timeline } from "./timeline";
import { sqlInput } from "./tools-kit";

type Args = Record<string, unknown>;
type Status = "writing" | "published" | "failed";
export type Report = {
  id: string; reveal_date: string; status: Status; origin: string; figures: unknown; words: unknown; microdollars: number; published_at: string | null; problem: string | null;
  messages: Message[]; run: string | null; since: number; tries: number;
};
export type Recommendation = ReportAction & { id: string; reveal_date: string; place: number; status: string; note: string | null; decided_by: string | null; decided_at: string | null };
type Pull = { number: number; title: string; opened_at: string; merged_at: string | null };

const NAMES: Record<string, string> = { [ME]: "Ada Admin", [OTHER]: "Otto Other" };
const SIX_MINUTES = 6 * 60_000;
let ids = 0;
const newId = () => `20000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? null)) as T;
const ok = (data: unknown): Result => ({ data, error: null });
const no = (code: string, message: string): Result => ({ data: null, error: { code, message } });
const now = () => new Date(Date.now()).toISOString();
const dateOf = (instant: unknown) => new Date(Date.parse(String(instant)) + 10 * 3_600_000).toISOString().slice(0, 10);

// --- What Claude writes ------------------------------------------------------------

export const action = (changes: Partial<ReportAction> = {}): ReportAction => ({
  title: "Remind people on Friday night",
  what: "Send one more reminder to people who haven't picked.",
  evidence: "Fewer people picked on Saturday than on any other day.",
  measure: "At least 50 people pick for the 17 January reveal",
  check_on: "2027-01-17",
  area: "Product",
  effort: "Low",
  confidence: "Medium",
  ...changes,
});

export const goodWords = (changes: Partial<ReportWords> = {}): ReportWords => ({
  headline: "Three in four people picked a song this week.",
  summary: ["Picking held steady.", "More people came back each day.", "The mix had its best week."],
  actions: [action()],
  follow_ups: [],
  insights: { retention: ["Most of last week's pickers returned."], engagement: ["Evenings are the busiest."], growth: ["New people mostly come from invites."] },
  tables: [{ title: "Picks by sign-up method", columns: ["Method", "People"], rows: [["Google", "some"], ["Email", "others"]] }],
  ...changes,
});

// Figures as they're saved, each number different from its neighbours.
export const someFigures = (changes: Partial<ReportFigures> = {}): ReportFigures => ({
  headline: {
    picked: { now: { count: 45, outOf: 60 }, before: { count: 42, outOf: 56 } },
    pickedAgain: { now: { count: 35, outOf: 41 }, before: { count: 32, outOf: 39 } },
    dailyActive: { now: 12.4, before: 9.1 },
    visits: { now: 754, before: 612 },
    plays: { now: 803, before: 641 },
    accounts: { now: 143, before: 138 },
    newAccounts: { now: 5, before: 8 },
  },
  charts: {
    picked: ["2026-12-20", "2026-12-27", "2027-01-03"].map((revealDate, index) => ({ revealDate, count: 31 + index * 7, outOf: 52 + index * 4 })),
    pickedAgain: ["2026-12-20", "2026-12-27", "2027-01-03"].map((revealDate, index) => ({ revealDate, count: 23 + index * 6, outOf: 33 + index * 4 })),
    dailyActive: ["2027-01-01", "2027-01-02", "2027-01-03"].map((day, index) => ({ day, people: 14 + index * 5 })),
  },
  mixes: ["2026-12-22", "2026-12-29"].map((opensOn, index) => ({ opensOn, eligible: 211 + index, opened: 171 + index, answers: 161 + index })),
  ...changes,
});

// Claude's reply with the report's words, however it was asked for them: as
// JSON in its answer, or through a tool that takes them.
export const writes =
  (words: unknown, rest: Reply = {}) =>
  (request: Request): Reply => {
    const own = (request.tools ?? []).find((tool) => !AGENT_TOOLS.some(({ name }) => name === tool.name));
    return own ? { content: [toolUse(String(own.name), copy(words) as Record<string, unknown>)], stop: "tool_use", ...rest } : { content: [text(JSON.stringify(words))], ...rest };
  };
let looks = 0;
export const look = (rest: Reply = {}) => lookUp("query_analytics", sqlInput(`select ${++looks} as look`), rest);
// Whether a request lets Claude look anything up.
const mayLook = (request: Request) => {
  const { tools = [], tool_choice: choice } = request as Request & { tool_choice?: { type: string; name?: string } };
  return tools.some(({ name }) => name === "query_analytics") && choice?.type !== "none" && (choice?.type !== "tool" || choice.name === "query_analytics");
};
// A Claude that looks things up for as long as it's allowed to (and once more,
// if it's only told to stop), then writes.
export function keepsLooking(words: unknown, rest: Reply = {}, atMost = 13) {
  let asked = 0;
  return Array.from({ length: 40 }, () => (request: Request): Reply => (mayLook(request) && asked++ < atMost ? look(rest) : writes(words)(request)));
}
// Every text in a message, whatever holds it.
export function textsIn(value: unknown): string {
  if (typeof value === "string") return value;
  return typeof value === "object" && value !== null ? Object.values(value).map(textsIn).join("\n") : "";
}

// --- The reports -----------------------------------------------------------------------

const serverOnly = (answer: (args: Args) => Result) => (args: Args, by: Client) => (by === "server" ? answer(args) : no("42501", "permission denied for function"));
const going = (report: Report) => report.run !== null && Date.now() - report.since < SIX_MINUTES;

export const reports = {
  all: [] as Report[],
  recommendations: [] as Recommendation[],
  pulls: [] as Pull[],

  reset(world: Parameters<typeof fillWorld>[0] = {}) {
    store.reset();
    reports.all = [];
    reports.recommendations = [];
    reports.pulls = [];
    fillWorld(world);
    for (const name of Object.keys(FUNCTIONS)) reports.restore(name);
  },
  // Puts one of these functions back after database.fail() or throwFrom().
  restore(name: string) {
    database.handle(name, (args, by) => {
      timeline.push({ what: "database", name, args: copy(args) });
      // With nobody logged in, only the server's client may: the session's is refused, as the real one is.
      return by === "user" && userState.user === null ? no("42501", "Admins only") : FUNCTIONS[name](args, by);
    });
  },
  // The one report there is.
  only(): Report {
    expect(reports.all, "there should be one report").toHaveLength(1);
    return reports.all[0];
  },
  // A report there already is: last week's, published, unless told otherwise.
  add(changes: Partial<Report> = {}): Report {
    const report: Report = {
      id: newId(), reveal_date: LAST_REVEAL_DATE, status: "published", origin: "written", figures: someFigures(), words: goodWords({ headline: "Last week was quiet." }), microdollars: 0,
      published_at: "2026-12-28T03:36:00.000Z", problem: null, messages: [], run: null, since: 0, tries: 0, ...changes,
    };
    reports.all.push(report);
    return report;
  },
  recommend(changes: Partial<Recommendation> = {}): Recommendation {
    const made: Recommendation = { ...action(), id: newId(), reveal_date: LAST_REVEAL_DATE, place: 1, status: "open", note: null, decided_by: null, decided_at: null, ...changes };
    reports.recommendations.push(made);
    return made;
  },
};

const FUNCTIONS: Record<string, (args: Args, by: Client) => Result> = {
  agent_query: () => ok([{ rows: [{ found: 12 }], truncated: false, problem: null }]),
  agent_list_reports: () =>
    ok(
      [...reports.all].sort((one, other) => (one.reveal_date < other.reveal_date ? 1 : -1)).map(({ reveal_date, status, words, origin, published_at, problem }) => ({
        reveal_date, status, headline: (words as ReportWords | null)?.headline ?? null, origin, published_at, problem,
      })),
    ),
  agent_read_report({ p_reveal_date }) {
    const published = reports.all.filter(({ status }) => status === "published").sort((one, other) => (one.reveal_date < other.reveal_date ? 1 : -1));
    const found = p_reveal_date ? reports.all.find(({ reveal_date }) => reveal_date === p_reveal_date) : published[0];
    if (!found) return ok([]);
    const { reveal_date, status, origin, figures, words, microdollars, published_at, problem } = found;
    return ok([copy({ reveal_date, status, origin, figures, words, microdollars, published_at, problem })]);
  },
  agent_list_recommendations: ({ p_reveal_date }) =>
    ok(
      reports.recommendations
        .filter(({ reveal_date }) => !p_reveal_date || reveal_date === p_reveal_date)
        .map(({ decided_by, ...rest }) => ({ ...rest, decided_by_name: decided_by ? (NAMES[decided_by] ?? null) : null })),
    ),
  agent_mark_recommendation({ p_id, p_status, p_note }, by) {
    if (by !== "user") return no("42501", "Admins only");
    if (!["open", "done", "dropped"].includes(String(p_status)) || String(p_note ?? "").length > 500) return no("22023", "Not that");
    const found = reports.recommendations.find(({ id }) => id === p_id);
    if (!found) return no("P0002", "There's no such recommendation");
    Object.assign(found, { status: p_status, note: p_note ?? null, decided_by: ME, decided_at: now() });
    return ok(null);
  },

  agent_start_report: serverOnly(({ p_reveal_at, p_origin, p_again }) => {
    const revealed = Date.parse(String(p_reveal_at));
    if (!(Date.now() - revealed >= 86_400_000) || !["written", "test"].includes(String(p_origin))) return no("22023", "Not that reveal");
    let report = reports.all.find(({ reveal_date }) => reveal_date === dateOf(p_reveal_at));
    if (report && (report.status === "published" || going(report) || (report.status === "failed" && p_again !== true))) return ok([]);
    report ??= reports.add({ reveal_date: dateOf(p_reveal_at), origin: String(p_origin), status: "writing", figures: null, words: null, published_at: null });
    if (report.status === "failed") Object.assign(report, { status: "writing", tries: 0, problem: null });
    report.run = newId();
    report.since = Date.now();
    return ok([copy({ report_id: report.id, run_id: report.run, figures: report.figures, messages: report.messages, microdollars: report.microdollars })]);
  }),
  agent_save_report_step: serverOnly(({ p_report_id, p_run_id, p_figures, p_messages, p_microdollars }) => {
    const report = reports.all.find(({ id, run }) => id === p_report_id && run !== null && run === p_run_id);
    if (!report) return no("55000", "That run isn't the report's current one");
    if (p_figures) report.figures = copy(p_figures);
    report.messages.push(...copy((p_messages ?? []) as Message[]));
    report.microdollars += Number(p_microdollars ?? 0);
    return ok(null);
  }),
  agent_publish_report: serverOnly(({ p_report_id, p_run_id, p_words }) => {
    const report = reports.all.find(({ id, run }) => id === p_report_id && run !== null && run === p_run_id);
    if (!report) return no("55000", "That run isn't the report's current one");
    Object.assign(report, { status: "published", words: copy(p_words), published_at: now(), run: null, problem: null });
    (p_words as ReportWords).actions.forEach((one, index) => reports.recommend({ ...copy(one), reveal_date: report.reveal_date, place: index + 1 }));
    return ok(null);
  }),
  agent_report_failed: serverOnly(({ p_report_id, p_run_id, p_problem }) => {
    const report = reports.all.find(({ id, run }) => id === p_report_id && run !== null && run === p_run_id);
    if (!report) return ok(null);
    report.tries += 1;
    Object.assign(report, { run: null, problem: String(p_problem), status: report.tries >= 3 ? "failed" : "writing" });
    return ok(null);
  }),

  agent_read_pull_request: ({ p_number }) =>
    ok(reports.pulls.filter(({ number }) => number === p_number).map((pull) => ({ ...pull, author: "LMx34", state: pull.merged_at ? "merged" : "open", labels: [], description: `All about ${pull.title}` }))),
  // The real one gives the latest 20 opened.
  agent_search_pull_requests: ({ p_words, p_state, p_from, p_to }) =>
    ok(
      reports.pulls
        .map((pull) => ({ ...pull, author: "LMx34", state: pull.merged_at ? "merged" : "open", labels: [] }))
        .filter(({ title, state, opened_at }) => (!p_state || state === p_state) && (!p_from || dateOf(opened_at) >= String(p_from)) && (!p_to || dateOf(opened_at) <= String(p_to)) && title.toLowerCase().includes(String(p_words ?? "").toLowerCase()))
        .sort((one, other) => Date.parse(other.opened_at) - Date.parse(one.opened_at))
        .slice(0, 20),
    ),
};

// --- Writing one -------------------------------------------------------------------------

// As the timer does, unless it's told to try again.
export async function write(again?: boolean) {
  const { writeReport } = await import("@/features/agents/reports/write");
  return writeReport({ now: Date.now(), ...(again === undefined ? {} : { again }) });
}
// The timer's next call.
export const wait = (minutes: number) => void vi.advanceTimersByTime(minutes * 60_000);
// Writes and publishes the report, and gives it.
export async function written(): Promise<Report & { figures: ReportFigures; words: ReportWords }> {
  const { state, revealDate } = await write();
  expect({ state, revealDate }).toEqual({ state: "published", revealDate: REVEAL_DATE });
  const report = reports.all.find(({ reveal_date }) => reveal_date === REVEAL_DATE)!;
  expect(report.status).toBe("published");
  return report as Report & { figures: ReportFigures; words: ReportWords };
}
export const resultsIn = (messages: Message[]) => messages.flatMap(blocksOf).filter((block) => block.type === "tool_result");
