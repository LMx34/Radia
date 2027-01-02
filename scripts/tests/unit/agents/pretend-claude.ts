// A pretend Claude: it takes the place of Claude's address on the internet, so
// the real library and the real request are tested. Import it before anything
// from src/features/agents. Nothing else may be called at all.
//
//   claude.replies = [lookUp("query_analytics", { sql }), says("You have 12 accounts.")]
//   await answerQuestion(…)
//   claude.requests[0].messages
//
// Replies are given in turn. With none left, it says "Here you are.". Like the
// real one it refuses a request that breaks its rules (a look-up without its
// result, say), and each is noted in `claude.mistakes`, which should be empty.
import { timeline } from "./timeline";

export type Block = Record<string, unknown> & { type: string };
export type Message = { role: string; content: string | Block[] };
export type Request = {
  model: string;
  max_tokens: number;
  system: unknown;
  tools: Record<string, unknown>[];
  messages: Message[];
  raw: string; // the request exactly as it was sent
  headers: Headers;
};
export type Usage = { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
export type Reply = {
  content?: Block[];
  stop?: string;
  usage?: Usage;
  // Refused before it starts, with this status.
  status?: number;
  // What goes wrong once all of `content` has been sent.
  then?: "error" | "drop";
  // Waited for after all of `content` has been sent, before it ends.
  hold?: Promise<unknown>;
};

// What Claude's own errors say, which nobody should see.
export const RAW_ERROR = "raw-words-from-claude";
export const KEY = "sk-ant-pretend-key-0123456789";

export const text = (words: string): Block => ({ type: "text", text: words });
let uses = 0;
export const toolUse = (name: string, input: Record<string, unknown>): Block => ({ type: "tool_use", id: `toolu_${String(++uses).padStart(4, "0")}`, name, input });
export const says = (words: string, rest: Reply = {}): Reply => ({ content: [text(words)], ...rest });
export const lookUp = (name: string, input: Record<string, unknown>, rest: Reply = {}): Reply => ({ content: [toolUse(name, input)], stop: "tool_use", ...rest });
// A look-up whose input was still being written when the answer was cut off.
export const cutLookUp = (name: string, json: string): Reply => ({ content: [{ ...toolUse(name, {}), partial: json }], stop: "max_tokens" });

export const claude = {
  replies: [] as (Reply | ((request: Request) => Reply))[],
  requests: [] as Request[],
  mistakes: [] as string[],
  reset() {
    claude.replies = [];
    claude.requests = [];
    claude.mistakes = [];
  },
};

export const blocksOf = ({ content }: Message): Block[] => (typeof content === "string" ? [text(content)] : content);
// Messages as they're read, whichever way they're written: a plain text is one
// block, and where the cache is marked isn't part of them.
export const plain = (messages: Message[]) =>
  messages.map((message) => ({
    role: message.role,
    content: blocksOf(message).map((block) => {
      const rest = { ...block };
      delete rest.cache_control;
      return rest;
    }),
  }));
// Every word in a request's messages that isn't a look-up or its result.
export const textIn = (messages: Message[]) => messages.flatMap(blocksOf).map((block) => (block.type === "text" ? String(block.text) : "")).join("\n");

function mistakeIn(request: Request & { stream?: boolean }): string | null {
  const { messages } = request;
  if (request.stream !== true) return "the answer wasn't asked for as it's written";
  if (!Number.isInteger(request.max_tokens) || request.max_tokens < 1) return "max_tokens isn't a whole number";
  if (!Array.isArray(messages) || messages.length === 0) return "there are no messages";
  if ((request.raw.match(/"cache_control":\{/g) ?? []).length > 4) return "the cache is marked in more than 4 places";
  const talk = messages.filter((message) => message.role !== "system");
  if (talk[0]?.role !== "user") return "the first message isn't a user's";
  if (talk.at(-1)?.role !== "user") return "the last message is Claude's own";
  for (const [index, message] of talk.entries()) {
    if (message.role !== "user" && message.role !== "assistant") return `there's no role ${message.role}`;
    const blocks = blocksOf(message);
    if (blocks.length === 0 || blocks.some((block) => block.type === "text" && !String(block.text ?? "").trim())) return "a message is empty";
    const asked = index === 0 ? [] : blocksOf(talk[index - 1]).filter((block) => block.type === "tool_use").map((block) => block.id);
    const answered = blocks.filter((block) => block.type === "tool_result").map((block) => block.tool_use_id);
    if (JSON.stringify([...asked].sort()) !== JSON.stringify([...answered].sort())) return "look-ups and results don't match";
  }
  return null;
}

const DEFAULT_USAGE: Usage = { input_tokens: 1_000, output_tokens: 100 };
const failure = (status: number, type: string) =>
  new Response(JSON.stringify({ type: "error", error: { type, message: RAW_ERROR } }), {
    status,
    // So the library doesn't wait and try again by itself.
    headers: { "content-type": "application/json", "x-should-retry": "false" },
  });

function stream({ content = [], stop = "end_turn", usage = DEFAULT_USAGE, then, hold }: Reply, model: string): Response {
  const encoder = new TextEncoder();
  const whole = { cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...usage };
  async function* events(): AsyncGenerator<Record<string, unknown> & { type: string }> {
    yield { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { ...whole, output_tokens: 1 } } };
    for (const [index, block] of content.entries()) {
      const { partial, ...sent } = block;
      const pieces = (words: string) => words.match(/[\s\S]{1,2000}?(?:\s|$)|[\s\S]{1,2000}/gu) ?? [];
      if (block.type === "text") {
        yield { type: "content_block_start", index, content_block: { ...sent, text: "" } };
        for (const piece of pieces(String(block.text))) yield { type: "content_block_delta", index, delta: { type: "text_delta", text: piece } };
      } else if (block.type === "tool_use") {
        yield { type: "content_block_start", index, content_block: { ...sent, input: {} } };
        for (const piece of pieces(typeof partial === "string" ? partial : JSON.stringify(block.input))) yield { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: piece } };
      } else {
        yield { type: "content_block_start", index, content_block: { ...sent, thinking: "", signature: "" } };
        yield { type: "content_block_delta", index, delta: { type: "thinking_delta", thinking: block.thinking } };
        yield { type: "content_block_delta", index, delta: { type: "signature_delta", signature: block.signature } };
      }
      yield { type: "content_block_stop", index };
    }
    await hold;
    if (then === "drop") throw new Error(RAW_ERROR);
    if (then === "error") {
      yield { type: "error", error: { type: "overloaded_error", message: RAW_ERROR } };
      return;
    }
    yield { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: whole };
    yield { type: "message_stop" };
  }
  const source = events();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await source.next();
        if (done) controller.close();
        else controller.enqueue(encoder.encode(`event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`));
      } catch (error) {
        controller.error(error);
      }
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

async function pretendFetch(input: string | URL | globalThis.Request, init?: RequestInit): Promise<Response> {
  const sent = new globalThis.Request(input, init);
  const url = new URL(sent.url);
  if (url.origin !== "https://api.anthropic.com" || url.pathname !== "/v1/messages") {
    claude.mistakes.push(`${url.origin}${url.pathname} was called`);
    throw new Error(`Nothing but Claude's messages may be called: ${url.origin}${url.pathname}`);
  }
  const raw = await sent.text();
  const request = { ...JSON.parse(raw), raw, headers: sent.headers } as Request;
  claude.requests.push(request);
  timeline.push({ what: "claude", request });
  const mistake = mistakeIn(request);
  if (mistake) {
    claude.mistakes.push(mistake);
    return failure(400, "invalid_request_error");
  }
  const next = claude.replies.shift() ?? says("Here you are.");
  const reply = typeof next === "function" ? next(request) : next;
  if (reply.status) return failure(reply.status, { 401: "authentication_error", 429: "rate_limit_error", 529: "overloaded_error" }[reply.status] ?? "api_error");
  return stream(reply, request.model);
}

// For good, not for one test: the library may keep hold of `fetch` and the key
// from when it's first loaded.
globalThis.fetch = pretendFetch as typeof fetch;
process.env.ANTHROPIC_API_KEY = KEY;
for (const name of ["VERCEL_ENV", "ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN"]) delete process.env[name];
