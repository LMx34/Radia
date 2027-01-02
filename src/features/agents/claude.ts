import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { ContentBlock, MessageParam, Usage } from "@anthropic-ai/sdk/resources/messages";
import type { AgentModel } from "./cost";
import { AGENT_GUIDE } from "./guide";
import { AGENT_INSTRUCTIONS } from "./instructions";
import { AGENT_TOOLS } from "./tools";

// The only place that calls Claude.

export const CHAT_MODEL: AgentModel = "claude-sonnet-5-6";
// Stub for /feature radia-agents-reports: replaced by the implementation.
export const REPORT_MODEL = undefined as unknown as AgentModel;

// - "test": made-up replies, never a call. Every preview (they're public),
//   and anywhere without a key that isn't the live site.
// - "off": the live site without a key, which says it isn't set up.
export function claudeMode(): "real" | "test" | "off" {
  const place = process.env.VERCEL_ENV;
  if (place === "preview") return "test";
  if (process.env.ANTHROPIC_API_KEY?.trim()) return "real";
  return place === "production" ? "off" : "test";
}

// Everything before the chat itself: the same to the byte on every call, so
// it's read from Claude's cache (at a twentieth of the price). The cache is
// marked here, for other chats, and at the end of the messages, for this one.
const SYSTEM = [{ type: "text" as const, text: `${AGENT_INSTRUCTIONS}\n\n${AGENT_GUIDE}`, cache_control: { type: "ephemeral" as const } }];
// Not eager_input_streaming: with it, an input that was cut short can look
// whole, and a plan would be saved with its end missing.
const TOOLS = AGENT_TOOLS as Anthropic.Tool[];
export const SENT_EVERY_TIME = { system: SYSTEM, tools: TOOLS };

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
// Throws ClaudeError if the reply didn't finish.
export async function callClaude(input: {
  messages: MessageParam[];
  maxTokens: number;
  onText: (text: string) => void;
  signal?: AbortSignal;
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
        model: CHAT_MODEL,
        max_tokens: input.maxTokens,
        output_config: { effort: "medium" },
        cache_control: { type: "ephemeral" },
        ...SENT_EVERY_TIME,
        messages: input.messages,
      },
      { signal: input.signal },
    );
    stream.on("text", input.onText);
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
