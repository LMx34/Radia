import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { MixPromptFigures } from "../mix";
import { loadRows } from "./call";

// Every opened prompt's figures, oldest first. The figures that need opens,
// listens or Spotify taps are null for a prompt that closed before their
// tracking began.
export async function loadMixPrompts(): Promise<MixPromptFigures[]> {
  const rows = await loadRows(await createClient(), "the Midweek Mix figures", "admin_mix_prompts", undefined as never);
  return rows.map((row) => {
    const tracking: MixPromptFigures["tracking"] = row.tracking === "full" || row.tracking === "partial" ? row.tracking : "none";
    const tracked = (value: number | null) => (tracking === "none" || value === null ? null : value);
    // Averages are null when there's nothing to average, whatever the
    // generated types say.
    const average = (value: number | null) => (value === null || value === undefined ? null : Number(value));
    return {
      id: row.prompt_id,
      opensOn: row.opens_on,
      prompt: row.prompt,
      opensAt: row.opens_at,
      closesAt: row.closes_at,
      tracking,
      eligible: row.eligible,
      answers: row.answers,
      opened: tracked(row.opened),
      viewersWhoOpened: tracked(row.viewers_who_opened),
      views: row.views,
      listens: tracked(row.listens),
      comments: row.comments,
      commenters: row.commenters,
      spotifyOpens: tracked(row.spotify_opens),
      answersByDay: [row.answers_day_1, row.answers_day_2, row.answers_day_3, row.answers_day_4],
      answersFinal6h: row.answers_final_6h,
      avgViewsPerAnswer: average(row.avg_views_per_answer as number | null),
      avgReachPercent: average(row.avg_reach_percent as number | null),
    };
  });
}

// One prompt's first opens and answers per hour, from it opening to closing.
export async function loadMixTimeline(promptId: string): Promise<{ hour: string; opens: number; answers: number }[]> {
  const rows = await loadRows(await createClient(), "the Midweek Mix timeline", "admin_mix_timeline", { p_prompt_id: promptId });
  return rows.map((row) => ({ hour: row.hour, opens: row.opens, answers: row.answers }));
}
