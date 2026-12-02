import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SongPicker, type CurrentPick } from "@/components/song-picker";
import { getCurrentUser } from "@/features/auth/current-user";
import { describeRevealTime, getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Pick a song" };

// The song picker. Your current pick (if any) is shown above the search.
export default function PickPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Pick your song</h1>
      <Suspense
        fallback={
          <>
            <p className="mt-1 h-5" />
            <div className="mt-12 h-12 rounded-full bg-grape/40" />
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
      "spotify_track_id, track_name, artist_name, album_name, album_art_url, spotify_url, caption",
    )
    .eq("user_id", user.id)
    .eq("reveal_at", new Date(next).toISOString())
    .maybeSingle();

  const currentPick: CurrentPick | null = pick && {
    track: {
      id: pick.spotify_track_id,
      name: pick.track_name,
      artists: pick.artist_name,
      albumName: pick.album_name,
      albumArtUrl: pick.album_art_url,
      albumArtSmallUrl: pick.album_art_url,
      spotifyUrl: pick.spotify_url,
      durationMs: null, // not stored; saving looks the song up on Spotify again
    },
    caption: pick.caption ?? "",
  };

  return <SongPicker revealLabel={describeRevealTime(next)} currentPick={currentPick} />;
}
