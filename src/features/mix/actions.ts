"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/features/auth/current-user";
import { findAlbumColour } from "@/features/pick/album-art";
import { captionLength, cleanCaption, MAX_CAPTION_LENGTH } from "@/features/pick/rules";
import { chosenFrom } from "@/features/spotify/listening";
import { getSongFor, SpotifyNotConnectedError } from "@/features/spotify/lookups";
import { recordMixChoice } from "@/features/spotify/song-choices";
import { createClient } from "@/lib/supabase/server";
import { ALREADY_ANSWERED, MIX_CLOSED } from "./messages";

// needsSpotify: the person isn't connected to Spotify, so the picker asks them to connect.
export type MixFormState = { error?: string; saved?: boolean; needsSpotify?: boolean };

const CONNECT_TO_PICK = "Connect your Spotify to pick a song.";

const CAPTION_TOO_LONG = `Please keep your caption to ${MAX_CAPTION_LENGTH} characters or fewer.`;

// Answers the current Midweek Mix with the song you selected and an optional
// caption: one new answer, which can never be changed afterwards (only its
// caption). The song's details come from the music service, never from the
// browser, as for picks, looked up only with the person's own Spotify
// connection (src/features/spotify/lookups.ts; without one, needsSpotify asks
// them to connect). The database only takes it while the prompt is open, and only once per person. On success the page refreshes, so the
// pop-out shows your answer.
export async function submitMixAnswer(_previous: MixFormState, formData: FormData): Promise<MixFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const promptId = String(formData.get("promptId") ?? "");
  const trackId = String(formData.get("trackId") ?? "");
  const caption = cleanCaption(String(formData.get("caption") ?? ""));
  if (captionLength(caption) > MAX_CAPTION_LENGTH) return { error: CAPTION_TOO_LONG };
  if (!trackId) return { error: "Please choose a song first." };

  let song;
  try {
    song = await getSongFor(user.id, trackId);
  } catch (error) {
    if (error instanceof SpotifyNotConnectedError) return { error: CONNECT_TO_PICK, needsSpotify: true };
    console.error("Looking up the song failed:", error);
    return { error: "Spotify isn’t responding right now. Please try again." };
  }
  if (!song) return { error: "We couldn’t find that song on Spotify. Please choose another." };

  const coverUrl = song.cover?.large ?? null;
  const supabase = await createClient();
  const { error } = await supabase.from("mix_answers").insert({
    prompt_id: promptId,
    user_id: user.id,
    spotify_track_id: song.spotifyId,
    track_name: song.title,
    artist_name: song.artistLine,
    album_name: song.album,
    album_art_url: coverUrl,
    spotify_url: song.links.spotify,
    // Only Apple's preview: Deezer's addresses expire, so they live in music
    // (as a track ID) and are fetched fresh when played.
    preview_url: song.itunesPreviewUrl(),
    album_colour: await findAlbumColour(coverUrl),
    music: song.toJSON(),
    caption: caption || null,
  });

  if (error) {
    // Refused by the rules: the prompt isn't open any more (this server's
    // clock and the pop-out said it was, but it closed as the answer arrived).
    if (error.code === "42501") {
      refresh();
      return { error: MIX_CLOSED };
    }
    // One answer per person per prompt: you'd already answered (say, on
    // another phone).
    if (error.code === "23505") {
      refresh();
      return { error: ALREADY_ANSWERED };
    }
    console.error("Saving a Midweek Mix answer failed:", error.code, error.message);
    return { error: "We couldn’t save your answer. Please try again." };
  }

  // Where the song was chosen from, for the admin centre.
  recordMixChoice({ userId: user.id, promptId, source: chosenFrom(formData.get("chosenFrom")) });

  refresh();
  return { saved: true };
}

// Changes the caption of your own answer, at any time (even after the mix
// has closed). An empty caption removes it. The song can't change: only the
// caption is sent, and the database refuses anything else.
export async function saveMixCaption(_previous: MixFormState, formData: FormData): Promise<MixFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const answerId = String(formData.get("answerId") ?? "");
  const caption = cleanCaption(String(formData.get("caption") ?? ""));
  if (captionLength(caption) > MAX_CAPTION_LENGTH) return { error: CAPTION_TOO_LONG };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("mix_answers")
    .update({ caption: caption || null })
    .eq("id", answerId)
    .eq("user_id", user.id)
    .select("id");
  // No row back means it isn't yours, or there's no such answer.
  if (error || !data?.length) {
    if (error) console.error("Saving a Midweek Mix caption failed:", error.code, error.message);
    return { error: "We couldn’t save your caption. Please try again." };
  }

  refresh();
  return { saved: true };
}
