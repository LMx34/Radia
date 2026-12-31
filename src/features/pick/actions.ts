"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { findAlbumColour } from "@/features/pick/album-art";
import { getCurrentUser, type CurrentUser } from "@/features/auth/current-user";
import { saveOnboarding } from "@/features/first-run/actions";
import { captionLength, cleanCaption, MAX_CAPTION_LENGTH } from "@/features/pick/rules";
import { describeRevealTime, getRevealTimes } from "@/features/reveal/times";
import { SongDetails } from "@/lib/music/schema";
import { music } from "@/lib/music/service";
import { createClient } from "@/lib/supabase/server";

export type PickFormState = { error?: string };
export type FirstPickState = { error?: string; savedFor?: string };

// The song picker's "Save pick": saves your pick and goes Home.
export async function savePick(
  _previous: PickFormState,
  formData: FormData,
): Promise<PickFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { error } = await storePick(user, formData);
  if (error) return { error };
  redirect("/");
}

// The same, for the first pick at the end of onboarding, which happens over
// Home: it says which reveal the pick was saved for rather than going there,
// and onboarding is then done. Home is redrawn underneath with the new pick.
export async function saveFirstPick(
  _previous: FirstPickState,
  formData: FormData,
): Promise<FirstPickState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { error, revealAt } = await storePick(user, formData);
  if (error !== undefined) return { error };
  await saveOnboarding("done");
  refresh();
  return { savedFor: describeRevealTime(revealAt) };
}

// Saves a pick for the upcoming reveal, replacing the one they had, and gives
// back which reveal that was, or what went wrong.
// The song's details come from the music service (Spotify, then previews and
// links from iTunes and Deezer) rather than being trusted from the browser,
// and the database only accepts the pick before the reveal.
async function storePick(
  user: CurrentUser,
  formData: FormData,
): Promise<{ error: string; revealAt?: undefined } | { error?: undefined; revealAt: number }> {
  const trackId = String(formData.get("trackId") ?? "");
  const caption = cleanCaption(String(formData.get("caption") ?? ""));
  if (captionLength(caption) > MAX_CAPTION_LENGTH) {
    return { error: `Please keep your caption to ${MAX_CAPTION_LENGTH} characters or fewer.` };
  }

  // A pick made now is for the upcoming reveal.
  const { next } = await getRevealTimes();
  const revealAt = new Date(next).toISOString();
  const supabase = await createClient();

  // Your current pick, if any: the music service keeps the previews and links
  // it already found if the song hasn't changed (say only the caption did).
  const { data: current } = await supabase
    .from("picks")
    .select("spotify_track_id, preview_url, album_colour, music")
    .eq("user_id", user.id)
    .eq("reveal_at", revealAt)
    .maybeSingle();

  let song;
  try {
    song = await music.getSong(trackId, { previous: SongDetails.parse(current?.music ?? null) });
  } catch (error) {
    console.error("Looking up the song failed:", error);
    return { error: "Spotify isn’t responding right now. Please try again." };
  }
  if (!song) {
    return { error: "We couldn’t find that song on Spotify. Please choose another." };
  }

  // The cover's main colour (for the Feed's tint), kept if the song hasn't
  // changed.
  const coverUrl = song.cover?.large ?? null;
  const albumColour =
    current?.spotify_track_id === song.spotifyId && current.album_colour
      ? current.album_colour
      : await findAlbumColour(coverUrl);

  const { error } = await supabase.from("picks").upsert(
    {
      user_id: user.id,
      reveal_at: revealAt,
      spotify_track_id: song.spotifyId,
      track_name: song.title,
      artist_name: song.artistLine,
      album_name: song.album,
      album_art_url: coverUrl,
      spotify_url: song.links.spotify,
      // Only Apple's preview: Deezer's addresses expire, so they live in
      // music (as a track ID) and are fetched fresh when played.
      preview_url: song.itunesPreviewUrl(),
      album_colour: albumColour,
      music: song.toJSON(),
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
  return { revealAt: next };
}
