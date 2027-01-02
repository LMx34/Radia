// Answering a question in a Radia Agents chat (src/features/agents/answer.ts):
// what's saved and when, what the page is sent as it goes, and how a chat
// carries on. Claude and the database are pretend ones (./pretend-claude.ts
// and ./chat-store.ts). Limits are in answer-limits.test.ts, and what goes
// wrong in answer-problems.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blocksOf, claude, lookUp, plain, says, text, textIn, toolUse, type Message } from "./pretend-claude";
import { ask, callsTo, ending, expectDone, GONE, ME, OTHER, problem, store, written } from "./chat-store";
import { watchLogs } from "./logs";
import { planInput, sqlInput } from "./tools-kit";
import { timeline } from "./timeline";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

const QUESTION = "How many people have an account?";
const look = () => lookUp("query_analytics", sqlInput("select count(*) as accounts from reporting.people"));
const resultsIn = (messages: Message[]) => messages.flatMap(blocksOf).filter((block) => block.type === "tool_result");
const indexOf = (test: (moment: (typeof timeline)[number]) => boolean) => timeline.findIndex(test);

beforeEach(() => {
  watchLogs();
  store.reset();
});
afterEach(() => expect(claude.mistakes).toEqual([]));

describe("a question in a new chat", () => {
  it("starts the chat, says which it is before anything else, and ends with the answer", async () => {
    claude.replies = [says("There are 12 accounts.")];
    const events = await ask(QUESTION);
    expect(events[0]).toEqual({ type: "chat", id: store.only().id });
    expect(written(events)).toBe("There are 12 accounts.");
    expectDone(events);
    expect(store.only().started_by).toBe(ME);
  });

  it("is saved, as asked by that person, before Claude is called", async () => {
    await ask(QUESTION);
    expect(callsTo("agent_start_answer")).toEqual([expect.objectContaining({ p_chat_id: null, p_asked_by: ME })]);
    expect(textIn(store.saved(store.only()).slice(0, 1))).toContain(QUESTION);
    const saved = indexOf((moment) => moment.what === "database" && moment.name === "agent_start_answer");
    expect(saved).toBeLessThan(indexOf((moment) => moment.what === "claude"));
  });

  it("gives the chat its title: the question, if it's short", async () => {
    await ask(QUESTION);
    expect(store.only().title).toBe(QUESTION);
  });

  it("cuts a long question to 80 characters for the title", async () => {
    const long = "Which week had the most picks, and did more people open the reveal that week than in the weeks before it?";
    await ask(long);
    const { title } = store.only();
    expect(title.length).toBeLessThanOrEqual(80);
    expect(title.length).toBeGreaterThan(70);
    expect(long.startsWith(title.replace(/…$|\.\.\.$/, "").trimEnd())).toBe(true);
  });

  it("never leaves half an emoji at the end of the title, which the database can't keep", async () => {
    for (const before of [78, 79, 80]) {
      store.reset();
      await ask(`${"a".repeat(before)}${"🎵".repeat(10)}`);
      expect(store.only().title).toMatch(/^a{70}/);
      expect(store.only().title.isWellFormed()).toBe(true);
    }
  });
});

describe("the answer", () => {
  it("is sent on as it's written, before it's finished", async () => {
    let finish = () => {};
    const hold = new Promise<void>((resolve) => (finish = resolve));
    claude.replies = [says("So far there are", { hold })];
    const seen: string[] = [];
    const asked = ask(QUESTION, { onEvent: (event) => void (event.type === "text" && seen.push(event.text)) });
    try {
      await vi.waitFor(() => expect(seen.join("")).toBe("So far there are"));
      expect(store.blocks(store.only()).some((block) => block.text === "So far there are")).toBe(false);
    } finally {
      finish();
    }
    expectDone(await asked);
  });

  it("is saved as Claude's once it's finished, and the chat can be asked something else", async () => {
    claude.replies = [says("There are 12 accounts.")];
    await ask(QUESTION);
    const chat = store.only();
    expect(plain(store.saved(chat)).at(-1)).toEqual({ role: "assistant", content: [text("There are 12 accounts.")] });
    expect(chat.answer).toBeNull();
    expectDone(await ask("And groups?", { chat }));
  });

  it("says what it cost in US cents, every call of it added up, and keeps that with the chat", async () => {
    claude.replies = [
      { ...look(), usage: { input_tokens: 5_000, output_tokens: 0 } }, // 1 cent
      says("There are 12.", { usage: { input_tokens: 0, output_tokens: 1_000, cache_read_input_tokens: 50_000 } }), // 1 cent, and half of one
    ];
    const events = await ask(QUESTION);
    expectDone(events);
    expect(ending(events).cents).toBeCloseTo(2.5, 5);
    expect(store.only().messages.reduce((sum, { microdollars }) => sum + (microdollars ?? 0), 0)).toBe(25_000);
  });
});

describe("looking something up", () => {
  it("runs the tool and gives Claude what it found", async () => {
    claude.replies = [look(), says("There are 12.")];
    const events = await ask(QUESTION);
    expectDone(events);
    expect(callsTo("agent_query")).toEqual([{ p_sql: "select count(*) as accounts from reporting.people" }]);
    expect(claude.requests).toHaveLength(2);
    const results = resultsIn(claude.requests[1].messages);
    expect(results).toHaveLength(1);
    expect(JSON.stringify(results[0].content)).toMatch(/accounts[\s\S]*12/);
  });

  it("says what it's looking at first, in words", async () => {
    claude.replies = [lookUp("get_figures", { section: "retention", period: "90" }), look(), says("Here.")];
    const events = await ask(QUESTION);
    const looking = events.flatMap((event) => (event.type === "looking" ? [event.what] : []));
    expect(looking).toEqual([expect.stringMatching(/retention/i), expect.stringMatching(/\S/)]);
    for (const what of looking) expect(what).not.toMatch(/get_figures|query_analytics|select|reporting\./);
    const said = indexOf((moment) => moment.what === "event" && moment.event.type === "looking" && moment.event.what === looking[1]);
    expect(said).toBeLessThan(indexOf((moment) => moment.what === "database" && moment.name === "agent_query"));
  });

  it("is saved with its result, together, before Claude is called again", async () => {
    const kept: number[] = [];
    claude.replies = [
      look(),
      () => {
        store.expectWhole(store.only());
        kept.push(resultsIn(store.saved(store.only())).length);
        return look();
      },
      () => {
        store.expectWhole(store.only());
        kept.push(resultsIn(store.saved(store.only())).length);
        return says("Done.");
      },
    ];
    expectDone(await ask(QUESTION));
    expect(kept).toEqual([1, 2]);
    // All or none: a look-up is never saved without what it found.
    for (const { p_messages } of callsTo("agent_add_messages")) {
      const blocks = (p_messages as Message[]).flatMap(blocksOf);
      expect(blocks.filter((block) => block.type === "tool_result")).toHaveLength(blocks.filter((block) => block.type === "tool_use").length);
    }
  });

  it("can be several at once, each answered", async () => {
    const both = [toolUse("query_analytics", sqlInput("select 1 as one")), toolUse("search_pull_requests", {})];
    claude.replies = [{ content: [text("Let me check."), ...both], stop: "tool_use" }, says("Done.")];
    const events = await ask(QUESTION);
    expectDone(events);
    expect(events.filter((event) => event.type === "looking").length).toBeGreaterThanOrEqual(1);
    expect(claude.requests).toHaveLength(2);
    const last = claude.requests[1].messages.filter((message) => message.role === "user").at(-1)!;
    expect(resultsIn([last]).map((block) => block.tool_use_id)).toEqual(both.map((block) => block.id));
  });

  it("carries on when one fails, and tells Claude so", async () => {
    claude.replies = [lookUp("query_analytics", { nonsense: true }), says("I couldn't look that up.")];
    const events = await ask(QUESTION);
    expectDone(events);
    expect(claude.requests).toHaveLength(2);
    expect(resultsIn(claude.requests[1].messages)).toEqual([expect.objectContaining({ is_error: true })]);
  });
});

describe("a plan asked for in the chat", () => {
  const PLAN = { title: "A tape deck", plan: "Add a tape deck to the stereo." };

  it("is saved for the person who asked, with its chat", async () => {
    claude.replies = [lookUp("save_plan", planInput(PLAN)), says("Saved.")];
    expectDone(await ask("Save a plan for a tape deck", { askedBy: OTHER }));
    expect(store.plans).toEqual([expect.objectContaining({ ...PLAN, chat_id: store.only().id, asked_by: OTHER })]);
  });
});

describe("a chat that goes on", () => {
  it("can be replied to by any admin, each question saved as its asker's", async () => {
    await ask(QUESTION);
    const chat = store.only();
    expectDone(await ask("And groups?", { chat, askedBy: OTHER }));
    expect(store.only()).toBe(chat);
    expect(chat.messages.flatMap(({ asked_by }) => (asked_by ? [asked_by] : []))).toEqual([ME, OTHER]);
    expect(chat.title).toBe(QUESTION);
  });

  it("is sent to Claude exactly as it happened, with what's new at the end", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.parse("2027-01-02T02:00:00Z"));
      const thinking = { type: "thinking", thinking: "I should count them.", signature: "c2lnbmVk" };
      const first = look();
      claude.replies = [{ ...first, content: [thinking, text("Let me look."), ...first.content!] }, says("There are 12.")];
      await ask(QUESTION);
      const chat = store.only();
      vi.setSystemTime(Date.parse("2027-01-09T22:30:00Z"));
      claude.replies = [look(), says("There are 3 groups.")];
      await ask("And groups?", { chat, askedBy: OTHER });
      vi.setSystemTime(Date.parse("2027-02-01T05:00:00Z"));
      await ask("Thanks. Anything else?", { chat });

      expect(claude.requests).toHaveLength(5);
      const sent = claude.requests.map((request) => plain(request.messages));
      sent.slice(1).forEach((messages, index) => expect(messages.slice(0, sent[index].length)).toEqual(sent[index]));
      // Claude's own turns, its thinking included, are what it wrote.
      const turns = sent[4].filter((message) => message.role === "assistant").map((message) => message.content);
      expect(turns[0]).toEqual([thinking, text("Let me look."), ...first.content!]);
      expect(turns[1]).toEqual([text("There are 12.")]);
      expect(turns[3]).toEqual([text("There are 3 groups.")]);
      expect(textIn(claude.requests[4].messages.slice(-2))).toContain("Anything else?");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a question that can't be asked", () => {
  it.each([["nothing", ""], ["only spaces", "  \n "], ["over 4,000 characters", "a".repeat(4_001)]])("is refused before anything is saved (%s)", async (_what, question) => {
    const { message } = problem(await ask(question));
    expect(message.length).toBeLessThan(300);
    expect(callsTo("agent_start_answer")).toEqual([]);
    expect(store.chats).toEqual([]);
    expect(claude.requests).toEqual([]);
  });

  it("can be exactly 4,000 characters", async () => {
    expectDone(await ask("a".repeat(4_000)));
    expect(textIn(claude.requests[0].messages)).toContain("a".repeat(4_000));
  });

  it("is refused while the chat is being answered, and isn't saved", async () => {
    const chat = store.chat({ answer: "00000000-0000-4000-8000-aaaaaaaaaaaa", since: Date.now() });
    problem(await ask(QUESTION, { chat }));
    expect(chat.messages).toEqual([]);
    expect(chat.answer, "the answer under way keeps its place").toBe("00000000-0000-4000-8000-aaaaaaaaaaaa");
    expect(claude.requests).toEqual([]);
    expect(store.spending).toEqual([]);
  });

  it("lets one through when two are asked at the same moment", async () => {
    const chat = store.chat();
    const both = await Promise.all([ask("One?", { chat }), ask("Two?", { chat, askedBy: OTHER })]);
    expect(both.map((events) => ending(events).type).sort()).toEqual(["done", "problem"]);
    expect(claude.requests).toHaveLength(1);
    expect(chat.messages.filter(({ asked_by }) => asked_by)).toHaveLength(1);
  });

  it("is refused in a chat that doesn't exist any more, which it says", async () => {
    const { message } = problem(await ask(QUESTION, { chat: GONE }));
    expect(message).toMatch(/delet|gone|exist|find/i);
    expect(store.chats).toEqual([]);
    expect(claude.requests).toEqual([]);
  });
});
