"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { describeDay } from "@/features/admin/format";
import { FIELD } from "@/features/admin/ui";
import { BUTTON } from "./buttons";
import { MAX_QUESTION } from "./limits";
import { AgentText } from "./markdown";
import { readEvents } from "./read-events";
import { describeCost, type Turn } from "./turns";

const EXAMPLES = [
  "How many people picked a song for each of the last four reveals?",
  "Are people who joined in the last month coming back?",
  "What shipped in the last week?",
  "What’s one small feature that could help more people pick every week?",
];

const REPORT_EXAMPLES = [
  "What’s behind the biggest change this week?",
  "Which suggested action should we do first, and why?",
  "Turn the first suggested action into a plan we can build from.",
];

const LOST = "The connection was lost.";

// What's happening to the question just asked from this page. `earlier` is
// the chat above it. The page's own copy takes over once it has the answer.
type Live = {
  earlier: Turn[];
  turn: Turn;
  chatId: string | null; // null until it's saved
  kept: string; // the part of the answer that's saved
  looking: string | null;
  state: "going" | "done" | "problem";
  message: string;
  canRetry: boolean;
};

// `reportDate` is the weekly report a new chat is about, if it's about one.
type Props = { chatId: string | null; reportDate?: string; turns: Turn[]; answering: boolean; me: string };

// The chat at this address. It starts afresh when another is opened, "New
// chat" included, but not when a new chat gets its own address part-way
// through its first answer, or that answer (or why it failed) would be lost.
export function Chat(props: Props) {
  const address = useSearchParams().get("chat");
  const [held, setHeld] = useState({ round: 0, address, started: null as string | null });
  if (held.address !== address) {
    const same = address !== null && address === held.started;
    setHeld({ round: same ? held.round : held.round + 1, address, started: same ? held.started : null });
  }
  return <OpenChat key={held.round} {...props} onStarted={(started) => setHeld((now) => ({ ...now, started }))} />;
}

// An open chat, or a new one (no chatId): its questions and answers, and the
// message box. `answering` is when someone's question is being answered
// elsewhere, or was when this page was closed.
function OpenChat({ chatId, reportDate, turns, answering, me, onStarted }: Props & { onStarted: (chatId: string) => void }) {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [live, setLive] = useState<Live | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const gone = useRef(false);

  const loaded = live !== null && live.state !== "going" && turns[live.earlier.length]?.finished;
  const now = loaded ? null : live;
  const shown = now ? [...now.earlier, now.turn] : turns;
  const busy = now?.state === "going";
  const unanswered = !now && turns.length > 0 && !turns[turns.length - 1].finished;
  const elsewhere = unanswered && answering;
  const openChat = now?.chatId ?? chatId;

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  // An answer being written elsewhere: looks again until it's there.
  useEffect(() => {
    if (!elsewhere) return;
    const again = setInterval(() => router.refresh(), 5_000);
    return () => clearInterval(again);
  }, [elsewhere, router]);

  // Opens at the latest message, and follows the answer unless they've
  // scrolled up to read.
  const asked = shown.length;
  useEffect(() => {
    if (asked > 0) end.current?.scrollIntoView({ block: "end" });
  }, [asked]);
  const length = now?.turn.answer.length ?? 0;
  useEffect(() => {
    const { scrollHeight } = document.documentElement;
    if (length > 0 && window.innerHeight + window.scrollY > scrollHeight - 200) end.current?.scrollIntoView({ block: "end" });
  }, [length]);

  // A null question carries on with the last one.
  async function ask(question: string | null) {
    if (busy) return;
    const saved = now && now.chatId === null ? now.earlier : shown;
    const last = saved.at(-1);
    let next: Live = {
      earlier: question === null ? saved.slice(0, -1) : saved,
      turn: question === null && last ? { ...last, answer: now ? now.kept : last.answer } : { question: question ?? "", askedBy: me, answer: "", cents: 0, finished: false },
      chatId: question === null ? openChat : null,
      kept: question === null && last ? (now ? now.kept : last.answer) : "",
      looking: null,
      state: "going",
      message: "",
      canRetry: false,
    };
    const show = (changes: Partial<Live>) => {
      next = { ...next, ...changes };
      setLive(next);
    };
    const add = (text: string) => show({ looking: null, turn: { ...next.turn, answer: next.turn.answer + text } });
    const fail = (message: string, canRetry: boolean) => {
      show({ state: "problem", message, canRetry, looking: null });
      // It wasn't saved, so it's put back to send again.
      if (question !== null && next.chatId === null) setTyped((current) => current || question);
    };
    show({});
    if (question !== null) setTyped("");

    try {
      const response = await fetch("/api/agents/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId: openChat, question, ...(openChat === null && reportDate ? { reportDate } : {}) }),
      });
      if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("application/x-ndjson")) {
        fail(response.status === 401 || response.redirected ? "You’ve been logged out. Please log in again." : "That couldn’t be sent. Please try again.", question === null);
        return;
      }
      // Carrying on starts a new paragraph after what was already written.
      let gap = next.turn.answer ? "\n\n" : "";
      for await (const event of readEvents(response.body)) {
        if (gone.current) return;
        if (event.type === "chat") {
          show({ chatId: event.id });
          // So reloading the page opens it.
          if (openChat === null) {
            onStarted(event.id);
            window.history.replaceState(null, "", `/admin/agents?chat=${event.id}`);
          }
        } else if (event.type === "text") {
          add(gap + event.text);
          gap = "";
        } else if (event.type === "looking") {
          show({ looking: event.what, kept: next.turn.answer });
        } else if (event.type === "done") {
          show({ state: "done", looking: null, turn: { ...next.turn, cents: event.cents, finished: true } });
        } else {
          fail(event.message, event.canRetry);
        }
      }
      if (next.state === "going") fail(LOST, next.chatId !== null);
    } catch {
      if (!gone.current) fail(LOST, next.chatId !== null);
    }
    if (!gone.current) router.refresh();
  }

  const canSend = !busy && !elsewhere && typed.trim() !== "";
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (canSend) void ask(typed);
  };
  // Enter sends with a keyboard, and starts a new line on a phone.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || !window.matchMedia("(pointer: fine)").matches) return;
    send(event);
  };
  const retry = (
    <button type="button" onClick={() => void ask(null)} className={BUTTON}>
      Try again
    </button>
  );

  return (
    <div>
      {shown.length === 0 ? (
        <div className="pb-6">
          <h2 className="text-lg font-semibold">{reportDate ? `About the weekly report for ${describeDay(reportDate)}` : "What would you like to know?"}</h2>
          <p className="mt-1 text-sm text-admin-text-2">
            {reportDate ? "Ask what’s behind it, or what to do next. The agent reads the report once you’ve asked." : "Ask how Radia is used or what has shipped, or plan a feature."}
          </p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {(reportDate ? REPORT_EXAMPLES : EXAMPLES).map((example) => (
              <button key={example} type="button" onClick={() => void ask(example)} className={`${BUTTON} min-h-12 py-2.5 text-left font-medium`}>
                {example}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <ol className="space-y-6 pb-6">
          {shown.map((turn, index) => (
            <li key={index}>
              <TurnView turn={turn} />
              {index === shown.length - 1 && now && (
                <div className="mt-3">
                  {busy && (
                    <p role="status" className="text-sm text-admin-text-2 motion-safe:animate-pulse">
                      {now.looking ?? (now.turn.answer ? "Writing…" : "Thinking…")}
                    </p>
                  )}
                  {now.state === "problem" && (
                    <div className="flex flex-wrap items-center gap-3">
                      <p role="alert" className="text-sm text-admin-down">{now.message}</p>
                      {now.canRetry && retry}
                    </div>
                  )}
                </div>
              )}
              {index === shown.length - 1 && elsewhere && (
                <p role="status" className="mt-3 text-sm text-admin-text-2">The agent is still answering. This page will show it when it’s done.</p>
              )}
              {index === shown.length - 1 && unanswered && !elsewhere && (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <p className="text-sm text-admin-text-2">This question wasn’t fully answered.</p>
                  {retry}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      <form onSubmit={send} className="sticky bottom-0 border-t border-admin-border bg-admin-canvas pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <p id="agents-notice" className="mb-2 text-xs text-admin-text-2">
          Questions are sent to Claude, so leave out people’s names and private details.
        </p>
        <div className="flex items-end gap-2">
          <textarea
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={onKeyDown}
            maxLength={MAX_QUESTION}
            rows={2}
            aria-label="Your question"
            aria-describedby="agents-notice"
            placeholder={shown.length === 0 ? "Ask a question…" : "Ask something else…"}
            className={`${FIELD} max-h-60 resize-none py-2.5 text-base [field-sizing:content] sm:text-sm`}
          />
          <button
            type="submit"
            disabled={!canSend}
            className="min-h-11 shrink-0 rounded-md bg-admin-accent px-5 text-sm font-semibold text-admin-canvas transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-admin-accent disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </form>
      <div ref={end} />
    </div>
  );
}

function TurnView({ turn: { question, askedBy, answer, cents, finished } }: { turn: Turn }) {
  return (
    <>
      <div className="ml-auto w-fit max-w-[90%] rounded-lg bg-admin-raised px-4 py-2.5">
        <p className="text-xs font-semibold text-admin-text-2">{askedBy ?? "Someone"}</p>
        <p className="mt-0.5 text-[15px] break-words whitespace-pre-wrap">{question}</p>
      </div>
      {answer && (
        <div className="mt-4">
          <AgentText text={answer} />
        </div>
      )}
      {finished && <p className="mt-2 text-xs text-admin-text-2">{describeCost(cents)}</p>}
    </>
  );
}
