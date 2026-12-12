import "server-only";
import type { MixAnswerer } from "@/lib/db/mix";
import type { Row } from "@/lib/db/types";

// Stub for /feature midweek-mix-answer: replaced by the implementation.
export type LoadedMix =
  | { status: "error" }
  | { status: "empty" }
  | {
      status: "ready";
      prompt: Row<"mix_prompts">;
      answer: Row<"mix_answers"> | null;
      answerers: MixAnswerer[];
      now: number;
    };

// Stub for /feature midweek-mix-answer: replaced by the implementation.
export async function loadMix(): Promise<LoadedMix> {
  return undefined as unknown as LoadedMix;
}
