// What holds an answer's cost down (src/features/agents/answer.ts): money set
// aside before every call, chat's share of the month, the rounds of look-ups,
// the time, and the length of a chat.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { costInMicrodollars } from "@/features/agents/cost";
import { blocksOf, claude, lookUp, says, textIn, type Request, type Usage } from "./pretend-claude";
import { ask, callsTo, expectDone, problem, retry, store, type Chat } from "./chat-store";
import { database } from "./database";
import { watchLogs } from "./logs";
import { sqlInput } from "./tools-kit";
import { timeline } from "./timeline";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

const QUESTION = "How many people have an account?";
const look = () => lookUp("query_analytics", sqlInput("select 1 as one"));
const looks = (count: number) => Array.from({ length: count }, look);
const lookUpsIn = (chat: Chat) => store.blocks(chat).filter((block) => block.type === "tool_use").length;

beforeEach(() => {
  watchLogs();
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
  vi.setSystemTime(Date.parse("2027-01-02T02:00:00Z"));
  store.reset();
});
afterEach(() => {
  vi.useRealTimers();
  expect(claude.mistakes).toEqual([]);
});

describe("the money for each call", () => {
  it("is set aside before it's made, and settled with what it cost after", async () => {
    const usages: Usage[] = [
      { input_tokens: 1_200, output_tokens: 80, cache_creation_input_tokens: 4_000 },
      { input_tokens: 300, output_tokens: 250, cache_read_input_tokens: 5_200 },
    ];
    claude.replies = [{ ...look(), usage: usages[0] }, says("There are 12.", { usage: usages[1] })];
    expectDone(await ask(QUESTION));
    const order = timeline.flatMap((moment) => (moment.what === "claude" ? ["call"] : moment.what === "database" && moment.name === "agent_set_aside" ? ["set aside"] : []));
    expect(order).toEqual(["set aside", "call", "set aside", "call"]);
    expect(store.spending.map(({ purpose, model, settled }) => ({ purpose, model, settled }))).toEqual(
      usages.map((usage) => ({ purpose: "chat", model: "claude-sonnet-5-6", settled: costInMicrodollars("claude-sonnet-5-6", usage) })),
    );
  });

  // The dearest a request can be: all its input written to the cache, and an
  // answer as long as it's allowed. In Chinese a character is a token or more.
  // English is taken at about four to a token, which is on the low side.
  it("is at least the most the call could cost, however dense the question", async () => {
    await ask("鑫".repeat(4_000));
    await ask("And now?", { chat: store.only() });
    expect(claude.requests).toHaveLength(2);
    const english = ({ system, tools }: Request) => JSON.stringify([system, tools]).length / 4;
    claude.requests.forEach((request, index) => {
      const most = costInMicrodollars("claude-sonnet-5-6", { input_tokens: 0, cache_creation_input_tokens: Math.ceil(4_000 + english(request)), output_tokens: request.max_tokens });
      expect(store.spending[index].aside).toBeGreaterThanOrEqual(most);
    });
  });

  it("is settled at nothing when Claude turns the call away", async () => {
    claude.replies = [{ status: 529 }];
    problem(await ask(QUESTION));
    expect(store.spending.map(({ settled }) => settled)).toEqual([0]);
  });

  it("is never counted as less than it's known to have cost when an answer breaks off", async () => {
    claude.replies = [says("There are", { then: "error", usage: { input_tokens: 2_000, output_tokens: 50 } })];
    problem(await ask(QUESTION));
    expect(store.spending).toHaveLength(1);
    const [{ aside, settled }] = store.spending;
    expect(settled ?? aside).toBeGreaterThanOrEqual(4_000); // what it had read
  });
});

describe("when chat's share of the month is used up", () => {
  it.each([
    ["in the middle of a month", "2027-01-15T02:00:00Z", /\b1(st)?( of)? February\b/],
    ["in December", "2026-12-15T02:00:00Z", /\b1(st)?( of)? January\b/],
    ["just after midnight on the 1st in Brisbane, still January elsewhere", "2027-01-31T14:30:00Z", /\b1(st)?( of)? March\b/],
  ])("sends nothing, and says so and when it starts again (%s)", async (_when, now, date) => {
    vi.setSystemTime(Date.parse(now));
    store.callsLeft = 0;
    const { message } = problem(await ask(QUESTION));
    expect(message).toMatch(/month/i);
    expect(message).toMatch(date);
    expect(claude.requests).toEqual([]);
    expect(store.only().answer).toBeNull();
  });

  it("keeps the steps already finished when it happens part-way", async () => {
    store.callsLeft = 1;
    claude.replies = [look()];
    const { message } = problem(await ask(QUESTION));
    expect(message).toMatch(/\b1(st)?( of)? February\b/);
    expect(claude.requests).toHaveLength(1);
    expect(lookUpsIn(store.only())).toBe(1);
    store.expectWhole(store.only());
  });

  it("sends nothing when the money can't be set aside at all", async () => {
    for (const breaks of ["fail", "throw"]) {
      store.reset();
      if (breaks === "fail") database.fail("agent_set_aside", { code: "57014", message: "Too slow" });
      else database.throwFrom("agent_set_aside", new Error("fetch failed"));
      problem(await ask(QUESTION));
      expect(claude.requests).toEqual([]);
    }
  });
});

describe("the rounds of look-ups", () => {
  it("can be 10, and then an answer", async () => {
    claude.replies = [...looks(10), says("There are 12.")];
    expectDone(await ask(QUESTION));
    expect(lookUpsIn(store.only())).toBe(10);
  });

  it("stop after 10: it says so, keeps them, and Try again carries on", async () => {
    claude.replies = looks(30);
    const { message, canRetry } = problem(await ask(QUESTION));
    expect(message).toMatch(/\S/);
    expect(canRetry).toBe(true);
    expect(callsTo("agent_query")).toHaveLength(10);
    expect(claude.requests.length).toBeLessThanOrEqual(11);
    const chat = store.only();
    expect(lookUpsIn(chat)).toBe(10);
    store.expectWhole(chat);

    claude.replies = [look(), says("There are 12.")];
    expectDone(await retry(chat));
    expect(lookUpsIn(chat)).toBe(11);
    expect(textIn(claude.requests.at(-1)!.messages).split(QUESTION)).toHaveLength(2);
  });
});

describe("the time an answer may take", () => {
  const after = (seconds: number) => () => {
    vi.advanceTimersByTime(seconds * 1_000);
    return look();
  };

  it("lets a call start just before 4 minutes", async () => {
    claude.replies = [after(235), says("There are 12.")];
    expectDone(await ask(QUESTION));
  });

  it("starts no call after 4 minutes: it says so, keeps what's done, and Try again carries on", async () => {
    claude.replies = [after(100), after(100), after(45), says("Too late.")];
    const { canRetry } = problem(await ask(QUESTION));
    expect(canRetry).toBe(true);
    expect(claude.requests).toHaveLength(3);
    const chat = store.only();
    expect(lookUpsIn(chat)).toBe(3);
    expect(chat.answer).toBeNull();

    claude.replies = [says("There are 12.")];
    expectDone(await retry(chat));
  });
});

describe("the length of a chat", () => {
  // About four characters to a token, and the pretend Claude counts the same.
  const long = (tokens: number) => says("word".repeat(tokens), { usage: { input_tokens: 2_000, output_tokens: tokens } });

  it("takes no more questions past 60,000 tokens, and suggests starting a new one", async () => {
    claude.replies = [long(35_000), { ...long(35_000), usage: { input_tokens: 37_000, output_tokens: 35_000 } }];
    await ask(QUESTION);
    const chat = store.only();
    expectDone(await ask("And then?", { chat }));
    const before = chat.messages.length;
    const { message } = problem(await ask("One more?", { chat }));
    expect(message).toMatch(/new/i);
    expect(chat.messages).toHaveLength(before);
    expect(chat.answer).toBeNull();
    expect(claude.requests).toHaveLength(2);
  });

  it("takes them well before that", async () => {
    claude.replies = [long(10_000)];
    await ask(QUESTION);
    expectDone(await ask("And then?", { chat: store.only() }));
    expect(claude.requests.at(-1)!.messages.flatMap(blocksOf).length).toBeGreaterThan(2);
  });
});
