import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SongPicker, type CurrentPick } from "@/features/pick/picker";
import { getCurrentUser } from "@/features/auth/current-user";
import { describeRevealTime, getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";
import { isExplicitPick } from "@/lib/music/schema";

export const metadata: Metadata = { title: "Pick a song" };

// The song picker. Your current pick (if any) is shown above the search.
export default function PickPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-[-0.3px]">Pick your song</h1>
      <Suspense
        fallback={
          <>
            <p className="mt-1 h-5" />
            <div className="mt-12 h-12 rounded-[14px] bg-surface" />
          </>
        }
      >
        <Picker />
      </Suspense>
    </>
  );
}

async function Picker() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { next } = await getRevealTimes();
  const supabase = await createClient();
  const { data: pick } = await supabase
    .from("picks")
    .select(
      "spotify_track_id, track_name, artist_name, album_name, album_art_url, music, caption",
    )
    .eq("user_id", user.id)
    .eq("reveal_at", new Date(next).toISOString())
    .maybeSingle();

  const currentPick: CurrentPick | null = pick && {
    // Saving looks the song up again, so only what the picker shows is needed.
    track: {
      id: pick.spotify_track_id,
      title: pick.track_name,
      artists: pick.artist_name,
      album: pick.album_name,
      coverSmallUrl: pick.album_art_url,
      explicit: isExplicitPick(pick),
    },
    caption: pick.caption ?? "",
  };

  return <SongPicker revealLabel={describeRevealTime(next)} currentPick={currentPick} />;
}
