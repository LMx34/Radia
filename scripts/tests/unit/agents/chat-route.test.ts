// The chat's address (src/app/api/agents/chat/route.ts): who may ask, what
// it takes, and the answer sent a line at a time.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/agents/chat/route";
import type { ChatEvent } from "@/features/agents/answer";
import { signOut } from "../support/user";
import { database } from "./database";
import { watchLogs } from "./logs";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
type Input = { chatId: string | null; question: string | null; askedBy: string; send: (event: ChatEvent) => void };
const answer = vi.hoisted(() => ({ answerQuestion: vi.fn<(input: Input) => Promise<void>>() }));
vi.mock("@/features/agents/answer", () => answer);

const CHAT = "33333333-3333-4333-8333-333333333333";
const ME = "11111111-1111-4111-8111-111111111111";
const EVENTS: ChatEvent[] = [{ type: "chat", id: CHAT }, { type: "text", text: "Two\nlines – and “quotes”" }, { type: "done", cents: 1.5 }];

const send = (body: unknown) =>
  POST(new NextRequest("https://radia.test/api/agents/chat", { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) }));
// Its status, or "not found" when Next.js would answer with that.
const statusOf = async (body: unknown) => {
  try {
    return (await send(body)).status;
  } catch (thrown) {
    return (thrown as Error).message === "notFound" ? 404 : thrown;
  }
};

beforeEach(() => {
  watchLogs();
  database.reset();
  answer.answerQuestion.mockImplementation(async ({ send }) => EVENTS.forEach((event) => send(event)));
});

describe("who may ask", () => {
  it("is refused with 401 when logged out", async () => {
    signOut();
    expect(await statusOf({ chatId: null, question: "How many?" })).toBe(401);
    expect(answer.answerQuestion).not.toHaveBeenCalled();
  });

  it("doesn't exist (404) for anyone who isn't an admin", async () => {
    database.notAnAdmin();
    expect(await statusOf({ chatId: null, question: "How many?" })).toBe(404);
    expect(answer.answerQuestion).not.toHaveBeenCalled();
  });
});

describe("what it takes", () => {
  it.each<[string, unknown]>([
    ["something that isn't JSON", "{nope"],
    ["nothing", null],
    ["a blank question", { chatId: null, question: "  \n" }],
    ["a question over 4,000 characters", { chatId: null, question: "a".repeat(4_001) }],
    ["a question that isn't text", { chatId: null, question: 7 }],
    ["no question", { chatId: CHAT }],
    ["a chat that isn't an ID", { chatId: "the last one", question: "How many?" }],
    ["carrying on without a chat", { chatId: null, question: null }],
  ])("refuses %s (400)", async (_what, body) => {
    expect(await statusOf(body)).toBe(400);
    expect(answer.answerQuestion).not.toHaveBeenCalled();
  });

  it.each([
    ["a question in a new chat", { chatId: null, question: "How many?" }],
    ["a question of 4,000 characters in a chat", { chatId: CHAT, question: "a".repeat(4_000) }],
    ["carrying on", { chatId: CHAT, question: null }],
  ])("takes %s, asked by the logged-in admin", async (_what, body) => {
    expect(await statusOf(body)).toBe(200);
    expect(answer.answerQuestion).toHaveBeenCalledTimes(1);
    expect(answer.answerQuestion.mock.calls[0][0]).toMatchObject({ ...body, askedBy: ME });
  });

  it("never takes who's asking from the request", async () => {
    await statusOf({ chatId: null, question: "How many?", askedBy: CHAT });
    for (const [input] of answer.answerQuestion.mock.calls) expect(input.askedBy).toBe(ME);
    expect(await statusOf({ chatId: null, question: "How many?" })).toBe(200);
  });
});

describe("the answer", () => {
  it("is one event to a line", async () => {
    const response = await send({ chatId: null, question: "How many?" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/x-ndjson/);
    const lines = (await response.text()).split("\n").filter(Boolean);
    expect(lines.map((line) => JSON.parse(line))).toEqual(EVENTS);
  });

  it("is sent as it's written, not all at the end", async () => {
    let finish = () => {};
    const waiting = new Promise<void>((resolve) => (finish = resolve));
    answer.answerQuestion.mockImplementation(async ({ send }) => {
      send(EVENTS[0]);
      await waiting;
      send(EVENTS[2]);
    });
    const response = await send({ chatId: null, question: "How many?" });
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    const { value } = await reader.read();
    expect(JSON.parse(new TextDecoder().decode(value))).toEqual(EVENTS[0]);
    finish();
    expect(JSON.parse(new TextDecoder().decode((await reader.read()).value))).toEqual(EVENTS[2]);
    expect((await reader.read()).done).toBe(true);
  });

  it("isn't broken off by the page closing", async () => {
    let finish = () => {};
    const waiting = new Promise<void>((resolve) => (finish = resolve));
    const reached: string[] = [];
    answer.answerQuestion.mockImplementation(async ({ send }) => {
      send(EVENTS[0]);
      await waiting;
      send(EVENTS[2]);
      reached.push("the end");
    });
    const response = await send({ chatId: null, question: "How many?" });
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    finish();
    await vi.waitFor(() => expect(reached).toEqual(["the end"]));
  });
});
