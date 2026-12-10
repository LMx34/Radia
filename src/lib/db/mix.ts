import { one } from "./errors";
import type { Db, Row } from "./types";

// The current Midweek Mix prompt: the readable one with the latest opens_at,
// or null if none has opened yet. The database never lets anyone read a
// prompt before it opens, so this needs no clock of its own. It's chosen by
// opens_at alone, so it stays current after it closes, until the next one
// opens.
export async function getCurrentMixPrompt(db: Db): Promise<Row<"mix_prompts"> | null> {
  return one(
    "Loading the current Midweek Mix",
    await db.from("mix_prompts").select("*").order("opens_at", { ascending: false }).limit(1).maybeSingle(),
  );
}
