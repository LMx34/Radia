import "server-only";
import { cache } from "react";
import { getCurrentUser } from "@/features/auth/current-user";
import { getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";

// Your pick for the upcoming reveal, looked up once per page (Home uses it
// for the "Your pick" card and the stereo's "on air" light). Call it inside
// <Suspense>.
export const getMyUpcomingPick = cache(async () => {
  const user = await getCurrentUser();
  if (!user) return { pick: null, failed: false };

  const { next } = await getRevealTimes();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("picks")
    .select("track_name, artist_name, album_art_url, preview_url, music, caption")
    .eq("user_id", user.id)
    .eq("reveal_at", new Date(next).toISOString())
    .maybeSingle();
  if (error) console.error("Loading your pick failed:", error.code, error.message);
  return { pick: data, failed: Boolean(error) };
});
