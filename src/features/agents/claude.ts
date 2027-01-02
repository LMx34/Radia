import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { ContentBlock, MessageParam, Usage } from "@anthropic-ai/sdk/resources/messages";
import type { AgentModel } from "./cost";
import { AGENT_GUIDE } from "./guide";
import { AGENT_INSTRUCTIONS } from "./instructions";
import { REPORT_INSTRUCTIONS } from "./reports/instructions";
import { REPORT_WORDS } from "./reports/shape";
import { AGENT_TOOLS, REPORT_TOOLS } from "./tools";

// The only place that calls Claude.

export const CHAT_MODEL: AgentModel = "claude-sonnet-5-6";
export const REPORT_MODEL: AgentModel = "claude-opus-5-6";

// - "test": made-up replies, never a call. Every preview (they're public),
//   and anywhere without a key that isn't the live site.
// - "off": the live site without a key, which says it isn't set up.
export function claudeMode(): "real" | "test" | "off" {
  const place = process.env.VERCEL_ENV;
  if (place === "preview") return "test";
  if (process.env.ANTHROPIC_API_KEY?.trim()) return "real";
  return place === "production" ? "off" : "test";
}

export type Purpose = "chat" | "report";

// The shape of a report's words. (Without the library's own reading of the
// reply, which throws on one that was cut off, before its cost is known.)
const { type, schema } = zodOutputFormat(REPORT_WORDS);

// Everything but the messages: the same to the byte on every call, so it's
// read from Claude's cache (at a twentieth of the price). The cache is marked
// here, for other chats, and at the end of the messages, for this one.
const systemOf = (instructions: string) => [{ type: "text" as const, text: `${instructions}\n\n${AGENT_GUIDE}`, cache_control: { type: "ephemeral" as const } }];
// Not eager_input_streaming: with it, an input that was cut short can look
// whole, and a plan would be saved with its end missing.
export const SENT_EVERY_TIME = {
  chat: { model: CHAT_MODEL, output_config: { effort: "medium" as const }, system: systemOf(AGENT_INSTRUCTIONS), tools: AGENT_TOOLS as Anthropic.Tool[] },
  // A report's words come as JSON in this shape.
  report: { model: REPORT_MODEL, output_config: { effort: "medium" as const, format: { type, schema } }, system: systemOf(REPORT_INSTRUCTIONS), tools: REPORT_TOOLS as Anthropic.Tool[] },
};

// Why Claude didn't answer. `turnedAway`: it refused the call before starting,
// so it cost nothing. Claude's own words are left out, here and in the logs.
export class ClaudeError extends Error {
  constructor(
    readonly reason: "busy" | "key" | "refused" | "broke",
    readonly turnedAway: boolean,
  ) {
    super(`Claude didn't answer (${reason})`);
  }
}

// Asks Claude once. Gives the words as they're written, then the whole reply.
// Throws ClaudeError if the reply didn't finish. `mayLookUp: false` stops it
// using its tools, but also costs the messages' cache, so it's a last resort.
export async function callClaude({ purpose = "chat", messages, maxTokens, onText, signal, mayLookUp = true }: {
  purpose?: Purpose;
  messages: MessageParam[];
  maxTokens: number;
  onText?: (text: string) => void;
  signal?: AbortSignal;
  mayLookUp?: boolean;
}): Promise<{ content: ContentBlock[]; stop_reason: string | null; usage: Usage }> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  const client = new Anthropic({
    // Given outright, so the library never looks for another login on this
    // computer, and sent in the API's own header for keys.
    apiKey: key,
    authToken: null,
    defaultHeaders: { "x-api-key": key, Authorization: null },
    // Money is set aside for one call, so it's never quietly made twice.
    maxRetries: 0,
    logLevel: "off",
  });
  try {
    const stream = client.messages.stream(
      {
        ...SENT_EVERY_TIME[purpose],
        max_tokens: maxTokens,
        cache_control: { type: "ephemeral" },
        ...(mayLookUp ? {} : { tool_choice: { type: "none" as const } }),
        messages,
      },
      { signal },
    );
    if (onText) stream.on("text", onText);
    const { content, stop_reason, usage } = await stream.finalMessage();
    return { content, stop_reason, usage };
  } catch (error) {
    const status = error instanceof Anthropic.APIError ? error.status : undefined;
    console.error("Calling Claude failed:", status ?? "it broke off");
    if (status === 401 || status === 403) throw new ClaudeError("key", true);
    if (status === 429 || status === 503 || status === 529) throw new ClaudeError("busy", true);
    // Anything else it won't accept: trying again may not help.
    if (typeof status === "number" && status < 500) throw new ClaudeError("refused", true);
    throw new ClaudeError("broke", typeof status === "number");
  }
}
