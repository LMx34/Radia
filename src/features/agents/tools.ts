// Stub for /feature radia-agents-data: replaced by the implementation.
import "server-only";

export type AgentTool = { name: string; description: string; input_schema: object };

export const AGENT_TOOLS: AgentTool[] = [];

export async function runAgentTool(name: string, input: unknown): Promise<{ ok: boolean; content: string }> {
  void name;
  void input;
  return { ok: false, content: "" };
}
