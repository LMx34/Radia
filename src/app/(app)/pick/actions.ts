"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { MAX_CAPTION_LENGTH } from "@/lib/pick-rules";
import { getRevealTimes } from "@/lib/reveal";
import { getTrack } from "@/lib/spotify";
import { createClient } from "@/lib/supabase/server";

export type PickFormState = { error?: string };

// Saves your pick for the upcoming reveal, replacing the one you had.
// The song's details are fetched from Spotify here rather than trusted from
// the browser, and the database only accepts it before the reveal.
export async function savePick(
  _previous: PickFormState,
  formData: FormData,
): Promise<PickFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const trackId = String(formData.get("trackId") ?? "");
  const caption = String(formData.get("caption") ?? "").replace(/\s+/g, " ").trim();
  if ([...caption].length > MAX_CAPTION_LENGTH) {
    return { error: `Please keep your caption to ${MAX_CAPTION_LENGTH} characters or fewer.` };
  }

  let track;
  try {
    track = await getTrack(trackId);
  } catch (error) {
    console.error("Spotify song lookup failed:", error);
    return { error: "Spotify isn’t responding right now. Please try again." };
  }
  if (!track) {
    return { error: "We couldn’t find that song on Spotify. Please choose another." };
  }

  // A pick made now is for the upcoming reveal.
  const { next } = await getRevealTimes();
  const supabase = await createClient();
  const { error } = await supabase.from("picks").upsert(
    {
      user_id: user.id,
      reveal_at: new Date(next).toISOString(),
      spotify_track_id: track.id,
      track_name: track.name,
      artist_name: track.artists,
      album_name: track.albumName,
      album_art_url: track.albumArtUrl,
      spotify_url: track.spotifyUrl,
      caption: caption || null,
    },
    { onConflict: "user_id,reveal_at" },
  );
  if (error) {
    console.error("Saving a pick failed:", error.code, error.message);
    return { error: "We couldn’t save your pick. Please try again." };
  }

  redirect("/");
}
