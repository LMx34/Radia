// When an answer goes wrong (src/features/agents/answer.ts): it says so in
// plain words, loses nothing that's finished, frees the chat, and "Try again"
// carries on. Nothing that was asked or answered reaches the logs.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claude, cutLookUp, KEY, lookUp, RAW_ERROR, says, text, textIn, toolUse, type Reply } from "./pretend-claude";
import { ask, callsTo, ending, expectDone, problem, retry, store } from "./chat-store";
import { database } from "./database";
import { watchLogs } from "./logs";
import { planInput, sqlInput } from "./tools-kit";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

const QUESTION = "How many people have an account?";
const SQL = "select 1 as one";
const look = (rest: Reply = {}) => lookUp("query_analytics", sqlInput(SQL), rest);
const timesAsked = (words: string) => words.split(QUESTION).length - 1;

let logs: () => string;
beforeEach(() => {
  logs = watchLogs();
  store.reset();
});
afterEach(() => expect(claude.mistakes).toEqual([]));

const FAILURES: [string, Reply][] = [
  ["is overloaded", { status: 529 }],
  ["is asked too often", { status: 429 }],
  ["rejects the key", { status: 401 }],
  ["breaks", { status: 500 }],
  ["is overloaded part-way through", says("There are", { then: "error" })],
  ["stops being reachable part-way through", says("There are", { then: "drop" })],
  ["cuts off the answer", says("There are twelve acc", { stop: "max_tokens" })],
];

describe.each(FAILURES)("when Claude %s", (_what, failure) => {
  it("says so in plain words, and offers to try again", async () => {
    claude.replies = [failure];
    const { message, canRetry } = problem(await ask(QUESTION));
    expect(message.length).toBeLessThan(300);
    expect(message).not.toMatch(new RegExp(`${RAW_ERROR}|_error|[{}]|\\b[45]\\d\\d\\b|sk-ant`));
    expect(canRetry).toBe(true);
    expect(store.only().answer, "the chat should be free again").toBeNull();
  });

  it("carries on from the last finished step, without repeating the question", async () => {
    claude.replies = [look(), failure];
    problem(await ask(QUESTION));
    const chat = store.only();
    store.expectWhole(chat);
    expect(callsTo("agent_query")).toHaveLength(1);

    claude.replies = [says("There are 12.")];
    const events = await retry(chat);
    expectDone(events);
    expect(callsTo("agent_query"), "the look-up isn't run again").toHaveLength(1);
    const { messages } = claude.requests.at(-1)!;
    expect(timesAsked(textIn(messages))).toBe(1);
    expect(JSON.stringify(messages)).toContain('"tool_result"');
    expect(timesAsked(textIn(store.saved(chat)))).toBe(1);
    expect(store.blocks(chat).at(-1)).toMatchObject(text("There are 12."));
  });
});

describe("a tool call that was cut off", () => {
  it.each([
    ["part-way through its input", () => cutLookUp("query_analytics", JSON.stringify(sqlInput(SQL)).slice(0, -6))],
    ["just as its input ended", () => cutLookUp("query_analytics", JSON.stringify(sqlInput(SQL)))],
  ])("is never run (%s)", async (_when, reply) => {
    claude.replies = [reply()];
    expect(problem(await ask(QUESTION)).canRetry).toBe(true);
    expect(callsTo("agent_query")).toEqual([]);
    store.expectWhole(store.only());
    expect(claude.requests).toHaveLength(1);
    expectDone(await retry(store.only()));
  });

  it("isn't run when the connection broke, either", async () => {
    claude.replies = [look({ then: "drop" })];
    problem(await ask(QUESTION));
    expect(callsTo("agent_query")).toEqual([]);
    store.expectWhole(store.only());
  });
});

describe("when Claude refuses", () => {
  it("says so in plain words, runs nothing, and the chat can go on", async () => {
    claude.replies = [{ content: [text("I can"), toolUse("query_analytics", sqlInput(SQL))], stop: "refusal" }];
    const { message } = problem(await ask(QUESTION));
    expect(message).not.toMatch(/refusal|stop_reason|[{}]/);
    expect(callsTo("agent_query")).toEqual([]);
    const chat = store.only();
    expect(chat.answer).toBeNull();
    store.expectWhole(chat);
    expectDone(await ask("How many groups are there?", { chat }));
  });
});

describe("when the chat is no longer this answer's", () => {
  it("stops at once if it was deleted part-way, and says so", async () => {
    claude.replies = [
      () => {
        store.chats = [];
        return look();
      },
    ];
    const { message } = problem(await ask(QUESTION));
    expect(message).toMatch(/\S/);
    expect(claude.requests).toHaveLength(1);
    expect(store.chats).toEqual([]);
    expect(store.spending[0]?.settled, "what it cost still counts").toBeGreaterThan(0);
  });
});

describe("when the page has gone", () => {
  it("keeps what was finished, and never throws", async () => {
    claude.replies = [look(), says("There are 12.")];
    await ask(QUESTION, {
      onEvent: (event) => {
        if (event.type === "looking") throw new Error("The page was closed");
      },
    });
    const chat = store.only();
    expect(textIn(store.saved(chat))).toContain(QUESTION);
    store.expectWhole(chat);
    expect(chat.answer).toBeNull();
    claude.replies = [];
    // Whether it went on without the page or stopped, the chat still works.
    expectDone(await ask("And groups?", { chat }));
  });
});

const WRITES = ["agent_start_answer", "agent_read_chat", "agent_add_messages", "agent_set_aside", "agent_settle", "agent_finish_answer"];

describe("when the database fails", () => {
  it.each(WRITES)("never throws, and still says how it ended (%s)", async (name) => {
    for (const breaks of [() => database.fail(name, { code: "57014", message: RAW_ERROR }), () => database.throwFrom(name, new Error(RAW_ERROR))]) {
      store.reset();
      breaks();
      claude.replies = [look(), says("There are 12.")];
      const end = ending(await ask(QUESTION));
      expect(end.message ?? "").not.toContain(RAW_ERROR);
    }
  });

  it("says there's a problem when the question or a step couldn't be saved", async () => {
    for (const name of ["agent_start_answer", "agent_add_messages"]) {
      store.reset();
      database.fail(name, { code: "57014", message: "Too slow" });
      problem(await ask(QUESTION));
      expect(claude.requests).toHaveLength(name === "agent_start_answer" ? 0 : 1);
    }
  });
});

it("never writes questions, answers, plans, results or the key to the logs", async () => {
  const script = () => [
    lookUp("query_analytics", sqlInput("select 'private-query'")),
    lookUp("save_plan", planInput({ title: "private-title", plan: "private-plan" })),
    says("private-answer"),
  ];
  database.answer("agent_query", [{ rows: [{ found: "private-result" }], truncated: false, problem: null }]);
  claude.replies = script();
  const events = await ask("private-question");
  expectDone(events);
  expect(store.plans).toHaveLength(1);

  for (const failure of FAILURES.map(([, reply]) => reply)) {
    claude.replies = [script()[0], { ...failure, content: failure.content && [text("private-answer")] }];
    await ask("private-question");
  }
  for (const name of [...WRITES, "agent_query", "agent_save_plan"]) {
    for (const breaks of ["fail", "throw"]) {
      if (breaks === "fail") database.fail(name, { code: "XX000", message: "near private-question private-answer private-plan" });
      else database.throwFrom(name, new Error("near private-question private-answer private-plan"));
      claude.replies = script();
      await ask("private-question");
      store.restore(name);
    }
  }
  expect(logs()).not.toMatch(/private-/);
  expect(logs()).not.toContain(KEY);
  expect(logs()).not.toContain(RAW_ERROR);
});
