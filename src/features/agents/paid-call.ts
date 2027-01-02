import "server-only";
import type { ContentBlock, MessageParam } from "@anthropic-ai/sdk/resources/messages";
import { callClaude, ClaudeError, SENT_EVERY_TIME, type Purpose } from "./claude";
import { costInMicrodollars } from "./cost";
import { mostTokens } from "./messages";
import { callAsServer } from "./server-functions";

// A call to Claude, paid for from its purpose's share of the month's money:
// the most it could cost is set aside first, and what it did cost settled after.

// Why there's no reply. "unchecked" (the limit couldn't be checked) and
// "spent" (there's no money left): nothing was sent. The rest are Claude's.
export class NoReply extends Error {
  // `microdollars` is what still counts towards the month for it.
  constructor(
    readonly reason: "unchecked" | "spent" | ClaudeError["reason"],
    readonly microdollars = 0,
  ) {
    super(`There was no reply from Claude (${reason})`);
  }
}

export type PaidReply = { content: ContentBlock[]; stop_reason: string | null; microdollars: number };

type Input = { purpose: Purpose; messages: MessageParam[]; maxTokens: number; signal: AbortSignal; onText?: (text: string) => void; mayLookUp?: boolean };

export async function payForCall({ purpose, messages, maxTokens, ...rest }: Input): Promise<PaidReply> {
  const { model } = SENT_EVERY_TIME[purpose];
  // The dearest it can be: everything sent written to the cache, and the
  // longest answer. (The extra is what Claude adds around messages and tools.)
  const most = costInMicrodollars(model, {
    input_tokens: 0,
    cache_creation_input_tokens: mostTokens(SENT_EVERY_TIME[purpose], messages) + 1_000,
    output_tokens: maxTokens,
  });
  const { data: paidFrom, error } = await callAsServer("set money aside", "agent_set_aside", { p_purpose: purpose, p_model: model, p_max_microdollars: most });
  if (error) throw new NoReply("unchecked");
  if (!paidFrom) throw new NoReply("spent");

  const settle = (microdollars: number) => callAsServer("settle what a call cost", "agent_settle", { p_id: paidFrom, p_microdollars: microdollars });
  try {
    const { content, stop_reason, usage } = await callClaude({ purpose, messages, maxTokens, ...rest });
    const microdollars = costInMicrodollars(model, usage);
    await settle(microdollars);
    return { content, stop_reason, microdollars };
  } catch (thrown) {
    if (!(thrown instanceof ClaudeError)) throw thrown;
    // One that broke off part-way was paid for, but it never said how much,
    // so everything set aside for it still counts.
    if (thrown.turnedAway) await settle(0);
    throw new NoReply(thrown.reason, thrown.turnedAway ? 0 : most);
  }
}
