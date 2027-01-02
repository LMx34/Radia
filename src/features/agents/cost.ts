// Stub for /feature radia-agents-data: replaced by the implementation.
export type AgentModel = "claude-sonnet-5-6" | "claude-opus-5-6";

export type AgentUsage = {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
};

export function costInMicrodollars(model: AgentModel, usage: AgentUsage): number {
  void model;
  void usage;
  return 0;
}
