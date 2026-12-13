import "server-only";
import { io } from "next/cache";
import { getCurrentMixPrompt } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { LiveMixCd } from "./live-cd";
import type { Row } from "@/lib/db/types";

// The Midweek Mix CD in Home's header: the current prompt, read as the
// signed-in person (so prompts that haven't opened stay unreadable), and the
// time now. If the prompt can't be loaded, the CD shows closed and Home
// carries on. Render it inside <Suspense>, as it reads the clock.
export async function HomeMixCd() {
  const [prompt, now] = await Promise.all([loadCurrentPrompt(), readClock()]);
  return <LiveMixCd prompt={prompt && { opens_at: prompt.opens_at, closes_at: prompt.closes_at }} serverNow={now} />;
}

// The server's clock, read when the page is asked for (never when it's
// pre-built).
export async function readClock(): Promise<number> {
  await io();
  return Date.now();
}

// The current prompt, or null if there isn't one or it couldn't be loaded
// (the CD then shows silver; the pop-out tells the two apart: loadMix).
async function loadCurrentPrompt(): Promise<Row<"mix_prompts"> | null> {
  try {
    return await getCurrentMixPrompt(await createClient());
  } catch (error) {
    console.error("Loading the Midweek Mix failed:", error instanceof Error ? error.message : error);
    return null;
  }
}
