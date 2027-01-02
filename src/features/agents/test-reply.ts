import type { ContentBlock, MessageParam } from "@anthropic-ai/sdk/resources/messages";
import { isQuestion } from "./messages";

// A made-up reply for previews and for computers without a key: one look-up,
// then an answer, so the chat goes through the same steps without Claude.

type Reply = { content: ContentBlock[]; stop_reason: string };

const WORDS = `**Test reply.** Claude isn't called here, so this is made up.

| Week | Picks |
|---|---|
| This one | 12 |
| The one before | 10 |

- Looking things up is real: I've just searched the pull requests.
- On the live site, this would be Claude's answer.`;

export async function testReply(messages: readonly MessageParam[], onText: (text: string) => void): Promise<Reply> {
  const last = messages.at(-1);
  if (last && isQuestion(last)) {
    const look = { type: "tool_use", id: `toolu_test_${messages.length}`, name: "search_pull_requests", input: {} };
    return { content: [look as ContentBlock], stop_reason: "tool_use" };
  }
  for (const piece of WORDS.match(/\S+\s*/g) ?? []) {
    onText(piece);
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  return { content: [{ type: "text", text: WORDS } as ContentBlock], stop_reason: "end_turn" };
}
