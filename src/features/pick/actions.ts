"use server";

import { redirect } from "next/navigation";
import { findAlbumColour } from "@/features/pick/album-art";
import { getCurrentUser } from "@/features/auth/current-user";
import { captionLength, cleanCaption, MAX_CAPTION_LENGTH } from "@/features/pick/rules";
import { getRevealTimes } from "@/features/reveal/times";
import { findPreviewUrl } from "@/features/pick/song-previews";
import { getTrack } from "@/features/pick/spotify";
import { createClient } from "@/lib/supabase/server";

export type PickFormState = { error?: string };

// Saves your pick for the upcoming reveal, replacing the one you had.
// The song's details are fetched from Spotify here rather than trusted from
// the browser, and the database only accepts it before the reveal. A
// 30-second preview is looked up on iTunes too (it's fine if there isn't one).
export async function savePick(
  _previous: PickFormState,
  formData: FormData,
): Promise<PickFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const trackId = String(formData.get("trackId") ?? "");
  const caption = cleanCaption(String(formData.get("caption") ?? ""));
  if (captionLength(caption) > MAX_CAPTION_LENGTH) {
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
  const revealAt = new Date(next).toISOString();
  const supabase = await createClient();

  // Keep the preview and album colour already found if only the caption
  // changed; otherwise look the song up on iTunes, and work out the cover's
  // main colour (for the Feed's tint), both at once.
  const { data: current } = await supabase
    .from("picks")
    .select("spotify_track_id, preview_url, album_colour")
    .eq("user_id", user.id)
    .eq("reveal_at", revealAt)
    .maybeSingle();
  const sameSong = current?.spotify_track_id === track.id;
  const [previewUrl, albumColour] = await Promise.all([
    sameSong && current.preview_url
      ? current.preview_url
      : findPreviewUrl({ trackName: track.name, artistName: track.artists, durationMs: track.durationMs }),
    sameSong && current.album_colour ? current.album_colour : findAlbumColour(track.albumArtUrl),
  ]);

  const { error } = await supabase.from("picks").upsert(
    {
      user_id: user.id,
      reveal_at: revealAt,
      spotify_track_id: track.id,
      track_name: track.name,
      artist_name: track.artists,
      album_name: track.albumName,
      album_art_url: track.albumArtUrl,
      spotify_url: track.spotifyUrl,
      preview_url: previewUrl,
      album_colour: albumColour,
      caption: caption || null,
    },
    { onConflict: "user_id,reveal_at" },
  );
  if (error) {
    // The database refuses your own pick only once its reveal has passed:
    // this server's clock said there was still time, but the reveal had just
    // happened by the time the pick arrived.
    if (error.code === "42501") {
      return { error: "This week’s songs have just been revealed, so your pick wasn’t saved. Please choose again for next week." };
    }
    console.error("Saving a pick failed:", error.code, error.message);
    return { error: "We couldn’t save your pick. Please try again." };
  }

  redirect("/");
}
