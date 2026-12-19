"use server";

import { redirect } from "next/navigation";
import { findAlbumColour } from "@/features/pick/album-art";
import { getCurrentUser } from "@/features/auth/current-user";
import { captionLength, cleanCaption, MAX_CAPTION_LENGTH } from "@/features/pick/rules";
import { getRevealTimes } from "@/features/reveal/times";
import { SongDetails } from "@/lib/music/schema";
import { chosenFrom } from "@/features/spotify/listening";
import { getSongFor, SpotifyNotConnectedError } from "@/features/spotify/lookups";
import { recordPickChoice } from "@/features/spotify/song-choices";
import { createClient } from "@/lib/supabase/server";

// needsSpotify: the person isn't connected to Spotify, so the picker asks them to connect.
export type PickFormState = { error?: string; needsSpotify?: boolean };

const CONNECT_TO_PICK = "Connect your Spotify to pick a song.";

// Saves your pick for the upcoming reveal, replacing the one you had.
// The song's details come from the music service (Spotify, then previews and
// links from iTunes and Deezer) rather than being trusted from the browser,
// and the database only accepts the pick before the reveal. Spotify is asked
// only with the person's own connection (src/features/spotify/lookups.ts):
// without one, nothing is saved and needsSpotify asks them to connect.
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

  // A pick made now is for the upcoming reveal.
  const { next } = await getRevealTimes();
  const revealAt = new Date(next).toISOString();
  const supabase = await createClient();

  // Your current pick, if any: the music service keeps the previews and links
  // it already found if the song hasn't changed (say only the caption did).
  const { data: current } = await supabase
    .from("picks")
    .select("id, spotify_track_id, preview_url, album_colour, music")
    .eq("user_id", user.id)
    .eq("reveal_at", revealAt)
    .maybeSingle();

  let song;
  try {
    song = await getSongFor(user.id, trackId, { previous: SongDetails.parse(current?.music ?? null) });
  } catch (error) {
    if (error instanceof SpotifyNotConnectedError) return { error: CONNECT_TO_PICK, needsSpotify: true };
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

  // Where the song was chosen from (search, a suggestion or a playlist), for
  // the admin centre: kept if only the caption changed.
  recordPickChoice({
    userId: user.id,
    revealAt,
    previousPickId: current?.id ?? null,
    source: chosenFrom(formData.get("chosenFrom")),
    sameSong: current?.spotify_track_id === song.spotifyId,
  });

  redirect("/");
}
