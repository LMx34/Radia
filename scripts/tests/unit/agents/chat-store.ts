// A pretend database that keeps chats, plans and spending the way the real
// functions do (the spec's "Database"), on top of ./database.ts. What the app
// saves is what it reads back, so tests needn't know how a message is kept.
// The real functions are checked in scripts/tests/database/rules.mjs.
//
//   vi.mock("@/lib/supabase/server", () => import("./database"));
//   vi.mock("@/lib/supabase/admin", () => import("./database"));
//   beforeEach(() => store.reset());
import { expect } from "vitest";
import type { ChatEvent } from "@/features/agents/answer";
import { testUser } from "../support/user";
import { database, type Client, type Result } from "./database";
import { blocksOf, claude, plain, type Block, type Message } from "./pretend-claude";
import { timeline } from "./timeline";

type Args = Record<string, unknown>;
type Saved = { role: string; content: unknown; asked_by: string | null; microdollars: number | null; created_at: string };
export type Chat = { id: string; title: string; started_by: string | null; last_message_at: string; answer: string | null; since: number; messages: Saved[] };
export type Plan = { id: string; title: string; plan: string; chat_id: string | null; asked_by: string | null; updated_at: string };

export const ME = testUser.id;
export const OTHER = "22222222-2222-4222-8222-222222222222";
export const GONE = "99999999-9999-4999-8999-999999999999"; // never the ID of anything
const NAMES: Record<string, string> = { [ME]: "Ada Admin", [OTHER]: "Otto Other" };
const SIX_MINUTES = 6 * 60_000;

let ids = 0;
const newId = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;
const now = () => new Date(Date.now()).toISOString();
const ok = (data: unknown): Result => ({ data, error: null });
const no = (code: string, message: string): Result => ({ data: null, error: { code, message } });
const copy = (value: unknown) => JSON.parse(JSON.stringify(value ?? null)) as unknown;
const nameOf = (id: string | null) => (id ? (NAMES[id] ?? null) : null);
const isUuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const WRONG_ID = no("22P02", "invalid input syntax for type uuid");

export const store = {
  chats: [] as Chat[],
  plans: [] as Plan[],
  spending: [] as { id: string; purpose: unknown; model: unknown; aside: number; settled: number | null }[],
  // How many more calls the month's limit allows.
  callsLeft: Infinity,

  reset() {
    store.chats = [];
    store.plans = [];
    store.spending = [];
    store.callsLeft = Infinity;
    timeline.length = 0;
    claude.reset();
    database.reset();
    for (const [name, answer] of Object.entries(FUNCTIONS)) store.restore(name, answer);
  },
  // Puts a function back after database.fail() or throwFrom().
  restore(name: string, answer = FUNCTIONS[name]) {
    database.handle(name, (args, by) => {
      timeline.push({ what: "database", name, args: copy(args) as Args });
      return answer(args, by);
    });
  },

  // An empty chat that someone has started.
  chat(changes: Partial<Chat> = {}): Chat {
    const chat: Chat = { id: newId(), title: "How many accounts are there?", started_by: ME, last_message_at: now(), answer: null, since: 0, messages: [], ...changes };
    store.chats.push(chat);
    return chat;
  },
  // One with a question and its answer, made without asking Claude.
  talked(changes: Partial<Chat> = {}): Chat {
    const chat = store.chat(changes);
    keep(chat, { role: "user", content: [{ type: "text", text: "How many accounts are there?" }], asked_by: chat.started_by });
    keep(chat, { role: "assistant", content: [{ type: "text", text: "There are 12." }], microdollars: 10_000 });
    return chat;
  },
  plan(changes: Partial<Plan> = {}): Plan {
    const plan: Plan = { id: newId(), title: "A stereo with a tape deck", plan: "Add a tape deck to the stereo.", chat_id: null, asked_by: ME, updated_at: now(), ...changes };
    store.plans.push(plan);
    return plan;
  },
  // The one chat there is.
  only(): Chat {
    expect(store.chats, "there should be one chat").toHaveLength(1);
    return store.chats[0];
  },
  saved: (chat: Chat): Message[] => chat.messages.map(({ role, content }) => ({ role, content: content as Message["content"] })),
  blocks: (chat: Chat): Block[] => store.saved(chat).flatMap(blocksOf),
  // Every look-up kept has its result kept with it.
  expectWhole(chat: Chat) {
    const messages = plain(store.saved(chat));
    messages.forEach(({ role, content }, index) => {
      const asked = role === "assistant" ? content.filter((block) => block.type === "tool_use").map((block) => block.id) : [];
      const answered = (messages[index + 1]?.content ?? []).filter((block) => block.type === "tool_result").map((block) => block.tool_use_id);
      expect(answered, "each look-up should be saved with its result").toEqual(expect.arrayContaining(asked));
    });
  },
};

const inOrder = (one: { last_message_at: string }, other: { last_message_at: string }) => Date.parse(other.last_message_at) - Date.parse(one.last_message_at);
const serverOnly = (answer: (args: Args) => Result) => (args: Args, by: Client) => (by === "server" ? answer(args) : no("42501", "permission denied for function"));
const answering = (chat: Chat) => chat.answer !== null && Date.now() - chat.since < SIX_MINUTES;

const FUNCTIONS: Record<string, (args: Args, by: Client) => Result> = {
  agent_list_chats: () =>
    ok(
      [...store.chats].sort(inOrder).slice(0, 100).map((chat) => ({
        id: chat.id, title: chat.title, started_by: chat.started_by, started_by_name: nameOf(chat.started_by), last_message_at: chat.last_message_at, answering: answering(chat),
      })),
    ),
  agent_read_chat({ p_chat_id: id }) {
    if (!isUuid(id)) return WRONG_ID;
    const found = store.chats.find((chat) => chat.id === id)?.messages ?? [];
    return ok(
      found.map((message, index) => ({
        position: index + 1, role: message.role, content: copy(message.content), asked_by_name: nameOf(message.asked_by), microdollars: message.microdollars, created_at: message.created_at,
      })),
    );
  },
  agent_list_plans: () =>
    ok([...store.plans].sort((one, other) => Date.parse(other.updated_at) - Date.parse(one.updated_at)).map((plan) => ({ ...plan, asked_by_name: nameOf(plan.asked_by) }))),
  agent_delete_chat: ({ p_chat_id: id }, by) => remove(store.chats, by, (chat) => chat.id === id && chat.started_by === ME),
  agent_delete_plan: ({ p_plan_id: id }, by) => remove(store.plans, by, (plan) => plan.id === id && plan.asked_by === ME),

  agent_start_answer: serverOnly(({ p_chat_id, p_asked_by, p_title, p_content }) => {
    if (p_chat_id !== null && p_chat_id !== undefined && !isUuid(p_chat_id)) return WRONG_ID;
    if (!NAMES[String(p_asked_by)]) return no("42501", "Not allowed");
    const found = p_chat_id ? store.chats.find((chat) => chat.id === p_chat_id) : store.chat({ title: String(p_title), started_by: String(p_asked_by) });
    if (!found) return no("P0002", "There's no such chat");
    if (answering(found)) return no("55006", "The chat is being answered");
    found.answer = newId();
    found.since = Date.now();
    if (p_content !== null && p_content !== undefined) keep(found, { role: "user", content: p_content, asked_by: String(p_asked_by) });
    return ok([{ chat_id: found.id, answer_id: found.answer }]);
  }),
  agent_add_messages: serverOnly(({ p_chat_id, p_answer_id, p_messages }) => {
    const chat = store.chats.find((one) => one.id === p_chat_id);
    if (!chat || chat.answer === null || chat.answer !== p_answer_id) return no("55000", "That answer isn't the chat's current one");
    const given = p_messages as { role: string; content: unknown; microdollars?: number | null }[];
    if (!Array.isArray(given) || given.some((one) => !["user", "assistant"].includes(one.role) || one.content === null || one.content === undefined)) return no("22023", "Those aren't messages");
    for (const one of given) keep(chat, { role: one.role, content: one.content, microdollars: one.microdollars ?? null });
    return ok(null);
  }),
  agent_finish_answer: serverOnly(({ p_chat_id, p_answer_id }) => {
    const chat = store.chats.find((one) => one.id === p_chat_id);
    if (chat?.answer === p_answer_id) chat!.answer = null;
    return ok(null);
  }),
  agent_save_plan: serverOnly(({ p_chat_id, p_asked_by, p_plan_id, p_title, p_plan }) => {
    const changes = { title: String(p_title), plan: String(p_plan), updated_at: now() };
    if (!p_plan_id) return ok(store.plan({ ...changes, chat_id: String(p_chat_id), asked_by: String(p_asked_by) }).id);
    const found = store.plans.find((plan) => plan.id === p_plan_id && plan.chat_id === p_chat_id);
    if (!found) return no("P0002", "There's no such plan in that chat");
    Object.assign(found, changes);
    return ok(found.id);
  }),

  agent_set_aside: serverOnly(({ p_purpose, p_model, p_max_microdollars }) => {
    if (!Number.isInteger(p_max_microdollars)) return no("22P02", "invalid input syntax for type bigint");
    if (store.callsLeft <= 0) return ok(null);
    store.callsLeft -= 1;
    const id = newId();
    store.spending.push({ id, purpose: p_purpose, model: p_model, aside: Number(p_max_microdollars), settled: null });
    return ok(id);
  }),
  agent_settle: serverOnly(({ p_id, p_microdollars }) => {
    const found = store.spending.find((one) => one.id === p_id);
    if (!found) return no("P0002", "There's no such call");
    found.settled = Number(p_microdollars);
    return ok(null);
  }),
  agent_query: () => ok([{ rows: [{ accounts: 12 }], truncated: false, problem: null }]),
};

function keep(chat: Chat, message: Partial<Saved> & { role: string; content: unknown }) {
  chat.messages.push({ asked_by: null, microdollars: null, created_at: now(), ...message, content: copy(message.content) });
  chat.last_message_at = now();
}

function remove<Row>(rows: Row[], by: Client, mine: (row: Row) => boolean): Result {
  const index = by === "user" ? rows.findIndex(mine) : -1;
  if (index === -1) return no("42501", "Not allowed");
  rows.splice(index, 1);
  return ok(null);
}

// Asks as the page would, and gives what it was sent.
export async function ask(question: string | null, { chat = null, askedBy = ME, onEvent }: { chat?: Chat | string | null; askedBy?: string; onEvent?: (event: ChatEvent) => void } = {}) {
  const { answerQuestion } = await import("@/features/agents/answer");
  const events: ChatEvent[] = [];
  await answerQuestion({
    chatId: typeof chat === "string" ? chat : (chat?.id ?? null),
    question,
    askedBy,
    send: (event) => {
      events.push(event);
      timeline.push({ what: "event", event });
      onEvent?.(event);
    },
  });
  return events;
}
export const retry = (chat: Chat) => ask(null, { chat });

// What was written for the person, put back together.
export const written = (events: ChatEvent[]) => events.map((event) => (event.type === "text" ? event.text : "")).join("");
// How it ended: every answer ends with one of these, once.
export function ending(events: ChatEvent[]): Partial<{ type: string; cents: number; message: string; canRetry: boolean }> {
  const endings = events.filter((event) => event.type === "done" || event.type === "problem");
  expect(endings, "it should end once, as done or with a problem").toHaveLength(1);
  expect(events.at(-1), "nothing should come after the end").toEqual(endings[0]);
  return endings[0];
}
export function problem(events: ChatEvent[]): { message: string; canRetry: boolean } {
  const end = ending(events);
  expect(end).toEqual({ type: "problem", message: expect.stringMatching(/\S/), canRetry: expect.any(Boolean) });
  return end as { message: string; canRetry: boolean };
}
export const expectDone = (events: ChatEvent[]) => expect(ending(events)).toEqual({ type: "done", cents: expect.any(Number) });
// Each database call of that name so far.
export const callsTo = (name: string) => timeline.flatMap((moment) => (moment.what === "database" && moment.name === name ? [moment.args] : []));
