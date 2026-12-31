import "server-only";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/features/auth/current-user";
import { getCurrentMixPrompt, getMyMixAnswer } from "@/lib/db";
import type { Row } from "@/lib/db/types";
import { createClient } from "@/lib/supabase/server";
import { readClock } from "./home-cd";

// Everything the Midweek Mix pop-out needs, read as the signed-in person (so
// the database's rules decide what's readable):
// - "error": something couldn't be loaded. Never shown as "no prompt yet".
// - "empty": no prompt has opened yet.
// - "ready": the current prompt, your answer to it (or null) and the
//   server's clock. (Everyone's answers are loadRack's.)
export type LoadedMix =
  | { status: "error" }
  | { status: "empty" }
  | {
      status: "ready";
      prompt: Row<"mix_prompts">;
      answer: Row<"mix_answers"> | null;
      now: number;
    };

// Reads the request's cookies and the clock, so render it inside <Suspense>.
export async function loadMix(): Promise<LoadedMix> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  try {
    const db = await createClient();
    const prompt = await getCurrentMixPrompt(db);
    if (!prompt) return { status: "empty" };
    const [answer, now] = await Promise.all([
      getMyMixAnswer(db, prompt.id, user.id),
      readClock(),
    ]);
    return { status: "ready", prompt, answer, now };
  } catch (error) {
    console.error("Loading the Midweek Mix failed:", error instanceof Error ? error.message : error);
    return { status: "error" };
  }
}
