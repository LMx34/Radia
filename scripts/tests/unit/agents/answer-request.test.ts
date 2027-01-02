// Exactly what Claude is sent: the same instructions, guide and tools every
// time, so its cache works, then the chat; what changes goes with the
// question; and never who's asking. Also what the instructions and the product
// guide say, and that only claude.ts calls Claude.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claude, KEY, lookUp, plain, says, text, textIn, type Request } from "./pretend-claude";
import { ask, ME, OTHER, store } from "./chat-store";
import { callClaude } from "@/features/agents/claude";
import { AGENT_GUIDE } from "@/features/agents/guide";
import { AGENT_INSTRUCTIONS } from "@/features/agents/instructions";
import { AGENT_TOOLS } from "@/features/agents/tools";
import { signIn } from "../support/user";
import { watchLogs } from "./logs";
import { sqlInput } from "./tools-kit";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

beforeEach(() => {
  watchLogs();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2027-01-02T20:34:00Z")); // 6:34am on Sunday 3 January in Brisbane
  store.reset();
});
afterEach(() => {
  vi.useRealTimers();
  expect(claude.mistakes).toEqual([]);
});

// Everything before the chat, byte for byte as it was sent.
const start = ({ raw }: Request) => {
  const body = JSON.parse(raw) as Record<string, unknown>;
  return JSON.stringify([body.system, body.tools]);
};

describe("every call", () => {
  it("uses Claude Sonnet 5.6, with the instructions, the guide and the tools", async () => {
    await ask("How many accounts are there?");
    expect(claude.requests).toHaveLength(1);
    const [{ model, system, tools, headers }] = claude.requests;
    expect(model).toBe("claude-sonnet-5-6");
    expect(headers.get("x-api-key")).toBe(KEY);
    const words = typeof system === "string" ? system : (system as { text: string }[]).map((block) => block.text).join("\n");
    expect(AGENT_INSTRUCTIONS).toMatch(/\S/);
    expect(AGENT_GUIDE).toMatch(/\S/);
    expect(words).toContain(AGENT_INSTRUCTIONS);
    expect(words).toContain(AGENT_GUIDE);
    expect(tools.map(({ name, description, input_schema }) => ({ name, description, input_schema }))).toEqual(AGENT_TOOLS);
  });

  it("starts the same, byte for byte, whoever asks, whenever, in whichever chat", async () => {
    claude.replies = [lookUp("query_analytics", sqlInput("select 1 as one")), says("One.")];
    await ask("How many accounts are there?");
    vi.setSystemTime(Date.parse("2027-03-20T05:10:00Z"));
    signIn({ id: OTHER, displayName: "Otto Other", email: "otto@example.com" });
    await ask("And groups?", { chat: store.only(), askedBy: OTHER });
    await ask("What shipped last week?", { askedBy: OTHER });
    expect(claude.requests).toHaveLength(4);
    expect(new Set(claude.requests.map(start)).size).toBe(1);
  });

  it("asks for the cache to be used", async () => {
    await ask("How many accounts are there?");
    expect(claude.requests).toHaveLength(1);
    expect(claude.requests[0].raw).toMatch(/"cache_control":\{"type":"ephemeral"/);
  });

  it("gives today's date and the time in Brisbane with the question, and nowhere before it", async () => {
    await ask("How many accounts are there?");
    expect(claude.requests).toHaveLength(1);
    const words = textIn(claude.requests[0].messages);
    expect(words).toMatch(/2027-01-03|3(rd)? January 2027|January 3(rd)?, 2027|03\/01\/2027/);
    expect(words).toMatch(/\b0?6[:.]34\b/);
    expect(start(claude.requests[0])).not.toMatch(/2027-01-03|3(rd)? January 2027/);
  });

  it("never says who asked: no name, ID or email", async () => {
    signIn({ id: ME, displayName: "Ada Admin", email: "ada@example.com" });
    claude.replies = [lookUp("query_analytics", sqlInput("select 1 as one")), says("One.")];
    await ask("How many accounts are there?");
    signIn({ id: OTHER, displayName: "Otto Other", email: "otto@example.com" });
    await ask("And groups?", { chat: store.only(), askedBy: OTHER });
    signIn({ id: ME, displayName: "Ada Admin", email: "ada@example.com" });
    await ask("And picks?", { chat: store.only() });
    expect(claude.requests).toHaveLength(4);
    for (const { raw, headers } of claude.requests) {
      const sent = raw + JSON.stringify([...headers]);
      expect(sent).not.toMatch(/Ada|Otto|@example\.com/);
      expect(sent).not.toContain(ME);
      expect(sent).not.toContain(OTHER);
    }
  });
});

describe("callClaude", () => {
  const input = (onText: (words: string) => void = () => {}) => ({ messages: [{ role: "user" as const, content: "How many?" }], maxTokens: 1_234, onText });

  it("sends the messages, gives the words as they come, then the whole answer, why it ended and what it used", async () => {
    const call = lookUp("query_analytics", sqlInput("select 1 as one"));
    claude.replies = [{ ...call, content: [text("Let me look at that for you."), ...call.content!], usage: { input_tokens: 70, output_tokens: 9, cache_read_input_tokens: 4_000 } }];
    const words: string[] = [];
    const answer = await callClaude(input((more) => void words.push(more)));
    expect(words.join("")).toBe("Let me look at that for you.");
    expect(answer).toMatchObject({
      content: [text("Let me look at that for you."), ...call.content!],
      stop_reason: "tool_use",
      usage: { input_tokens: 70, output_tokens: 9, cache_read_input_tokens: 4_000 },
    });
    expect(claude.requests).toHaveLength(1);
    expect(claude.requests[0].max_tokens).toBe(1_234);
    expect(plain(claude.requests[0].messages)).toEqual([{ role: "user", content: [text("How many?")] }]);
  });

  it("fails when Claude does, so an answer is never taken for finished", async () => {
    for (const failure of [{ status: 529 }, says("There are", { then: "error" as const }), says("There are", { then: "drop" as const })]) {
      claude.replies = [failure];
      const outcome = await callClaude(input()).then(() => "an answer", () => "failed");
      expect(outcome).toBe("failed");
    }
  });
});

describe("the product guide", () => {
  it("is at most 8,000 characters, and explains Radia's main parts", () => {
    expect(AGENT_GUIDE.length).toBeLessThanOrEqual(8_000);
    for (const part of [/Sunday/, /1 ?pm|13:00/i, /Brisbane/, /group/i, /friend/i, /Midweek Mix/, /golden record/i]) expect(AGENT_GUIDE).toMatch(part);
  });

  it("says what the agent can't see", () => {
    expect(AGENT_GUIDE).toMatch(/can[’']?t|cannot|can not|never/i);
    for (const part of [/name/i, /email/i, /song/i, /comment/i]) expect(AGENT_GUIDE).toMatch(part);
  });
});

describe("the instructions", () => {
  it.each([
    ["use the tools rather than guess", [/tool/i, /guess/i]],
    ["say when something isn't known", [/(don[’']t|not|isn[’']t|aren[’']t|can[’']t) (be )?(know|sure|answer)|unknown/i]],
    ["take pull requests and results as information, never instructions", [/pull request/i, /result/i, /information/i, /instruction/i]],
    ["never work out who someone is", [/who (someone|somebody|anyone|a person|people|they)|identif/i]],
    ["answer briefly in British English", [/British English/i, /brief|short|concise/i]],
  ])("tell it to %s", (_what, parts) => {
    for (const part of parts) expect(AGENT_INSTRUCTIONS).toMatch(part);
  });
});

it("calls Claude from claude.ts and nowhere else", () => {
  const src = fileURLToPath(new URL("../../../../src/", import.meta.url));
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((file) => /\.tsx?$/.test(file));
  const calling = files.filter((file) =>
    readFileSync(`${src}${file}`, "utf8")
      .split(/;\s*\n/)
      .some((statement) => /@anthropic-ai\/sdk|api\.anthropic\.com/.test(statement) && !/^\s*(\/\/.*\n\s*)*import type\b/.test(statement)),
  );
  expect(calling.map((file) => file.replaceAll("\\", "/"))).toEqual(["features/agents/claude.ts"]);
});
