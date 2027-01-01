import "server-only";
import { getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";
import { shareOf } from "../numbers";
import type { AdminUserRow } from "../users-table";
import { loadRows } from "./call";

// Every account, for the Users page.
export async function loadAdminUsers(): Promise<AdminUserRow[]> {
  const db = await createClient();
  const { previous } = await getRevealTimes();
  const rows = await loadRows(db, "the users list", "admin_users", { p_latest: new Date(previous).toISOString() });
  return rows.map((row) => ({
    id: row.user_id,
    name: row.display_name,
    signUpMethod: row.sign_up_method,
    createdAt: row.created_at,
    lastSeenAt: (row.last_seen_at as string | null) ?? null,
    activityScore: Number(row.activity_score),
    visits7d: row.visits_7d,
    visits30d: row.visits_30d,
    friends: row.friends,
    groups: row.groups,
    picks: row.picks,
    likes: row.likes,
    comments: row.comments,
    // Stub for /feature golden-record: replaced by the implementation.
    goldenGiven: 0,
    goldenReceived: 0,
    playbacks: row.playbacks,
    spotifyOpens: row.spotify_opens,
    mixAnswers: row.mix_answers,
    mixListens: row.mix_listens,
    pickRate: shareOf(row.eligible_picked, row.eligible_reveals),
    lastFour: row.recent_reveals > 0 ? { picked: row.recent_picked, reveals: row.recent_reveals } : null,
    streak: row.eligible_reveals > 0 ? row.streak : null,
    firstReveal: row.eligible_reveals > 0 ? (row.first_reveal_picked ? "picked" : "missed") : null,
    revealOpenRate: shareOf(row.tracked_opened, row.tracked_picks),
    // Null for someone who has never picked, whatever the generated types say.
    revealsSincePick: row.reveals_since_pick as number | null,
  }));
}
