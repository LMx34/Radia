import "server-only";
import type { ContentBlock, MessageParam, Usage } from "@anthropic-ai/sdk/resources/messages";

// Stub for /feature radia-agents-chat: replaced by the implementation.
export function claudeMode(): "real" | "test" | "off" | undefined {
  return undefined;
}

// Stub for /feature radia-agents-chat: replaced by the implementation.
export async function callClaude(input: {
  messages: MessageParam[];
  maxTokens: number;
  onText: (text: string) => void;
}): Promise<{ content: ContentBlock[]; stop_reason: string | null; usage: Usage }> {
  void input;
  return { content: [], stop_reason: null, usage: {} as Usage };
}
