// Stub for /feature radia-agents-reports: replaced by the implementation.
import "server-only";

export async function writeReport(input: { now: number; again?: boolean }): Promise<{ state: "published" | "writing" | "failed" | "nothing"; revealDate: string | null }> {
  void input;
  return { state: "nothing", revealDate: null };
}
