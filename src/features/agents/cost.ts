// What a Claude call costs, from the tokens it reports. Pure.

export type AgentModel = "claude-sonnet-5-6" | "claude-opus-5-6";

// The parts of a Claude reply's `usage` that are paid for.
export type AgentUsage = {
  input_tokens: number; // not counting cached ones
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
};

// US dollars per million tokens, which is also millionths of a dollar per
// token. Cache writes are at the 5-minute cache's price. (January 2027)
const PRICES: Record<AgentModel, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  "claude-sonnet-5-6": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  "claude-opus-5-6": { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
};

// In millionths of a US dollar, rounded up.
export function costInMicrodollars(model: AgentModel, usage: AgentUsage): number {
  const price = PRICES[model];
  // Added up in hundredths, as whole numbers, so that rounding up is exact.
  const hundredths =
    usage.input_tokens * Math.round(price.input * 100) +
    usage.output_tokens * Math.round(price.output * 100) +
    (usage.cache_creation_input_tokens ?? 0) * Math.round(price.cacheWrite * 100) +
    (usage.cache_read_input_tokens ?? 0) * Math.round(price.cacheRead * 100);
  return Math.ceil(hundredths / 100);
}
