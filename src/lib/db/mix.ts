import type { Db, Row } from "./types";

// Stub for /feature midweek-mix-home: replaced by the implementation.
export async function getCurrentMixPrompt(db: Db): Promise<Row<"mix_prompts"> | null> {
  void db;
  return null;
}
