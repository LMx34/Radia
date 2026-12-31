import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Feedback } from "../feedback";
import { loadRows } from "./call";

// The feedback survey's averages, over every response, and the latest 500
// responses with who sent each.
export async function loadFeedback(): Promise<Feedback> {
  const db = await createClient();
  const [[summary], rows] = await Promise.all([
    loadRows(db, "the feedback summary", "admin_feedback_summary", undefined as never), // always exactly one row
    loadRows(db, "the feedback", "admin_feedback", undefined as never),
  ]);
  return {
    responses: summary.responses,
    enjoyment: { average: summary.enjoyment_average, count: summary.enjoyment_count },
    ease: { average: summary.ease_average, count: summary.ease_count },
    recommend: { average: summary.recommend_average, count: summary.recommend_count },
    latest: rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      name: row.display_name,
      sentAt: row.sent_at,
      enjoyment: row.enjoyment,
      ease: row.ease,
      recommend: row.recommend,
      improvement: row.improvement,
      problem: row.problem,
    })),
  };
}
