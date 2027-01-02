import "server-only";
import type { ContentBlockParam, MessageParam, TextBlockParam, ToolResultBlockParam } from "@anthropic-ai/sdk/resources/messages";
import { brisbaneDay } from "@/features/admin/dates";
import { sendReportReady } from "@/features/notifications/server";
import { claudeMode } from "../claude";
import { answerBlocks, canonical, textOf } from "../messages";
import { NoReply, payForCall } from "../paid-call";
import { callAsServer } from "../server-functions";
import { storable } from "../text";
import { runReportTool } from "../tools";
import { whatItStartsWith } from "./context";
import { reportFigures } from "./figures";
import { loadReport } from "./load";
import { checkReport, type ReportFigures, type ReportWords } from "./shape";
import { testWords } from "./test-words";
import { latestReportable } from "./when";

// Writes the weekly report for the latest reveal: works out its figures, asks
// Claude for the words, runs what it wants to look up, checks what it wrote
// and publishes it. Each step is saved as it's done, so the timer's next call
// carries on from there, with the same messages.
//
// Nothing a report, a note or Claude says is ever logged.

export type ReportResult = { state: "published" | "writing" | "failed" | "nothing"; revealDate: string | null };

const MAX_LOOK_UPS = 12; // rounds
const MAX_COST = 400_000; // 40 US cents, in millionths of a dollar
// Its thinking and the words, with room to spare: Claude needs about twice
// the length when its answer has to fit a shape.
const MAX_WORDS_TOKENS = 16_000;
// Vercel stops a server run at 5 minutes. Writing the words can take nearly
// two, so no call starts after 3.
const LAST_CALL_MS = 3 * 60_000;
const STOP_MS = 285_000;

type Input = { now: number; again?: boolean };

// Never throws. "nothing" when there's nothing to write just now.
export async function writeReport(input: Input): Promise<ReportResult> {
  const finish = await startReport(input);
  return finish ? finish() : { state: "nothing", revealDate: null };
}

// Makes the latest report this run's own, and gives how to write it. Null if
// there's nothing to write: the reveal isn't 24 hours old, its report is there,
// being written or failed (and `again` isn't set), or the live site has no key.
export async function startReport({ now, again = false }: Input): Promise<(() => Promise<ReportResult>) | null> {
  const began = Date.now();
  const { revealAt, revealDate, ready } = latestReportable(now);
  const mode = claudeMode();
  if (!ready || mode === "off") return null;
  const { data } = await callAsServer("start a report", "agent_start_report", {
    p_reveal_at: new Date(revealAt).toISOString(),
    p_origin: mode === "real" ? "written" : "test",
    p_again: again,
  });
  const row = (data as { report_id: string; run_id: string; figures: ReportFigures | null; messages: MessageParam[] | null; microdollars: number }[] | null)?.[0];
  if (!row) return null;
  const run: Run = { reportId: row.report_id, runId: row.run_id, revealDate, revealAt, now, began, figures: row.figures, messages: canonical(row.messages ?? []), spent: Number(row.microdollars) };

  return async () => {
    try {
      const words = mode === "real" ? await wordsFromClaude(run) : await madeUpWords(run);
      if (!words) return { state: "writing", revealDate };
      await publish(run, words);
      if (mode === "real") await tellAdmins(revealDate, words.headline);
      return { state: "published", revealDate };
    } catch (error) {
      if (!(error instanceof Problem)) console.error("Writing the weekly report failed");
      await callAsServer("note a failed report", "agent_report_failed", {
        p_report_id: run.reportId, p_run_id: run.runId, p_problem: error instanceof Problem ? error.message : "Something went wrong.",
      });
      const report = await loadReport(revealDate, { asServer: true }).catch(() => null);
      return { state: report?.status === "failed" ? "failed" : "writing", revealDate };
    }
  };
}

type Run = {
  reportId: string;
  runId: string;
  revealDate: string;
  revealAt: number;
  now: number;
  began: number;
  figures: ReportFigures | null;
  messages: MessageParam[];
  spent: number; // millionths of a US dollar
};

// Why a try failed, in words for the admins.
class Problem extends Error {}

const WHY_NO_REPLY: Record<NoReply["reason"], string> = {
  spent: "This month’s money is used up.",
  unchecked: "The spending limit couldn’t be checked, so nothing was sent to Claude.",
  busy: "Claude was busy.",
  refused: "Claude turned the request down. A co-owner may need to check Radia’s account with Claude, such as its monthly limit.",
  key: "Claude didn’t accept Radia’s key. A co-owner needs to check it.",
  broke: "The connection to Claude broke off, or it took too long.",
};

// --- The words ---------------------------------------------------------------------

async function madeUpWords(run: Run): Promise<ReportWords> {
  if (!run.figures) await save(run, { figures: await loadFigures(run) });
  return testWords(run.revealDate);
}

const WHAT_TO_DO_NOW = "That's the last of your look-ups, so write the report now with what you have. If something couldn't be found out, leave it out.";

// Null when it's run out of time: the timer's next call carries on.
async function wordsFromClaude(run: Run): Promise<ReportWords | null> {
  if (run.messages.length === 0) {
    const figures = run.figures ?? (await loadFigures(run));
    const start = await whatItStartsWith(run.revealDate, run.now, figures).catch(() => {
      throw new Problem("What to follow up couldn’t be loaded.");
    });
    await save(run, { figures, messages: [{ role: "user", content: [{ type: "text", text: start }] }] });
  }

  const signal = AbortSignal.timeout(Math.max(STOP_MS - (Date.now() - run.began), 1));
  let corrected = false;
  for (;;) {
    if (Date.now() - run.began >= LAST_CALL_MS) return null;
    // Past its limits it's told to write with what it has. If it asks for more
    // all the same, its tools are taken away.
    const mayLookUp = !isOverLimit(run) || endsWith(run, WHAT_TO_DO_NOW);
    const reply = await payForCall({ purpose: "report", messages: run.messages, maxTokens: MAX_WORDS_TOKENS, signal, mayLookUp }).catch(async (error: unknown) => {
      if (!(error instanceof NoReply)) throw error;
      if (error.microdollars > 0) await save(run, { cost: error.microdollars });
      throw new Problem(WHY_NO_REPLY[error.reason]);
    });
    // Claude refuses a blank text if it's sent back, so one is never kept.
    const content = canonical(reply.content.filter((block) => block.type !== "text" || storable(block.text).trim())) as ContentBlockParam[];
    const keep = (answer: (TextBlockParam | ToolResultBlockParam)[]) =>
      save(run, { messages: [{ role: "assistant", content }, { role: "user", content: answer }], cost: reply.microdollars });
    // It was paid for, so its cost counts even though what it wrote isn't kept.
    const giveUp = async (why: string): Promise<never> => {
      await save(run, { cost: reply.microdollars });
      throw new Problem(why);
    };

    if (reply.stop_reason === "tool_use") {
      const refuse = isOverLimit(run);
      const results: ToolResultBlockParam[] = [];
      for (const block of content) {
        if (block.type !== "tool_use") continue;
        const { ok, content: found } = refuse ? { ok: false, content: "No more look-ups." } : await runReportTool(block.name, block.input);
        results.push({ type: "tool_result", tool_use_id: block.id, content: found, ...(ok ? {} : { is_error: true }) });
      }
      const isLast = !refuse && isOverLimit(run, { rounds: 1, cost: reply.microdollars });
      await keep([...results, ...(isLast ? [{ type: "text" as const, text: WHAT_TO_DO_NOW }] : [])]);
      continue;
    }
    if (reply.stop_reason === "refusal") return giveUp("Claude declined to write it.");
    if (reply.stop_reason === "max_tokens") return giveUp("What Claude wrote was cut off, as it was too long.");
    if (reply.stop_reason !== "end_turn" && reply.stop_reason !== "stop_sequence") return giveUp("Claude stopped before it had finished.");

    const checked = checkReport(readJson(textOf(content)), brisbaneDay(run.now));
    if (checked.ok) {
      await save(run, { cost: reply.microdollars });
      return checked.words;
    }
    if (corrected || content.length === 0) return giveUp("What Claude wrote didn’t pass the checks, even after it was asked to correct it.");
    corrected = true;
    const problems = checked.problems.slice(0, 20).map((problem) => `- ${problem}`);
    await keep([
      { type: "text", text: `The report can't be published yet:\n${problems.join("\n")}\n\nPut these right, and write the whole report again.` },
      ...(isOverLimit(run, { rounds: 0, cost: reply.microdollars }) ? [{ type: "text" as const, text: WHAT_TO_DO_NOW }] : []),
    ]);
  }
}

// What Claude wrote, or its own text when that isn't JSON.
function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const isLookUp = (message: MessageParam) => message.role === "user" && answerBlocks(message).some((block) => block.type === "tool_result");

// Counted over the whole report, whichever call of the timer made them.
function isOverLimit({ messages, spent }: Run, more = { rounds: 0, cost: 0 }): boolean {
  return messages.filter(isLookUp).length + more.rounds >= MAX_LOOK_UPS || spent + more.cost >= MAX_COST;
}

function endsWith({ messages }: Run, text: string): boolean {
  const block = messages.length > 0 ? answerBlocks(messages[messages.length - 1]).at(-1) : undefined;
  return block?.type === "text" && block.text === text;
}

async function loadFigures({ revealAt, now }: Run): Promise<ReportFigures> {
  return reportFigures(revealAt, now).catch(() => {
    throw new Problem("Some of the figures couldn’t be loaded.");
  });
}

// --- Saving it -----------------------------------------------------------------------

// Saves a step, and keeps this run's own copy the same.
async function save(run: Run, { figures = null, messages = [], cost = 0 }: { figures?: ReportFigures | null; messages?: MessageParam[]; cost?: number }): Promise<void> {
  const added = canonical(messages);
  const { error } = await callAsServer("save a report's step", "agent_save_report_step", {
    p_report_id: run.reportId, p_run_id: run.runId, p_figures: figures, p_messages: added, p_microdollars: cost,
  });
  if (error) throw new Problem("It couldn’t be saved.");
  run.figures = figures ?? run.figures;
  run.messages.push(...added);
  run.spent += cost;
}

async function publish(run: Run, words: ReportWords): Promise<void> {
  const { error } = await callAsServer("publish a report", "agent_publish_report", { p_report_id: run.reportId, p_run_id: run.runId, p_words: canonical(words) });
  if (!error) return;
  // With no code, the database never answered: it may have published it.
  const report = error.code ? null : await loadReport(run.revealDate, { asServer: true }).catch(() => null);
  if (report?.status !== "published") throw new Problem("It couldn’t be published.");
}

// Once. The report is out by now, so it isn't tried again if it can't be sent.
async function tellAdmins(revealDate: string, headline: string): Promise<void> {
  try {
    await sendReportReady(revealDate, headline);
  } catch {
    console.error("Telling the admins about the weekly report failed");
  }
}
