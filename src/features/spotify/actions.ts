"use server";

import { getCurrentUser } from "@/features/auth/current-user";
import { spotifyOAuthSettings } from "@/features/spotify/config";
import { saveWeekFor, type WeekTarget } from "@/features/spotify/save-week-server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// The signed-in person's Spotify connection, for Home's prompt, the sign-up
// step and Settings. All three are called from the browser, so they never
// throw: at worst the prompt stays away or Settings says it didn't work.

export type SpotifyStatus = {
  enabled: boolean;
  connected: boolean;
  spotifyName: string | null;
  dismissed: boolean;
};

const NOTHING: SpotifyStatus = { enabled: false, connected: false, spotifyName: null, dismissed: false };

// Their own status, through my_spotify_status() (the profile flags are
// hidden from everyone signed in, the owner included). All off when the
// feature is switched off, when logged out, or on any error.
export async function getMySpotifyStatus(): Promise<SpotifyStatus> {
  if (!spotifyOAuthSettings()) return NOTHING;
  try {
    const user = await getCurrentUser();
    if (!user) return NOTHING;
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("my_spotify_status").maybeSingle();
    if (error || !data) {
      if (error) console.error("Reading the Spotify status failed:", error.code, error.message);
      return NOTHING;
    }
    return {
      enabled: true,
      connected: data.connected === true,
      spotifyName: data.connected === true && typeof data.spotify_display_name === "string" ? data.spotify_display_name : null,
      dismissed: data.prompt_dismissed === true,
    };
  } catch (error) {
    console.error("Reading the Spotify status failed:", error);
    return NOTHING;
  }
}

// Home's "Don't ask again", kept on the account so no device asks again.
export async function dismissSpotifyPrompt(): Promise<{ saved: boolean }> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc("dismiss_my_spotify_prompt");
    if (error) {
      console.error("Saving \"Don't ask again\" for Spotify failed:", error.code, error.message);
      return { saved: false };
    }
    return { saved: true };
  } catch (error) {
    console.error("Saving \"Don't ask again\" for Spotify failed:", error);
    return { saved: false };
  }
}

// "Turn into a playlist" on the Feed and a group's page: makes a new playlist of
// the week the page showed (revealAt) in the signed-in person's Spotify, for
// the Feed or, with a groupId, that group, with the sheet's name, privacy
// (visibility "public", otherwise private), ticked songs (one trackId each)
// and optional base64 JPEG cover. Gives the playlist's address and whether
// its cover failed (the sheet says so itself), or the message to show. Never
// throws.
export type SaveWeekState = { saved: { url: string; coverFailed: boolean } | null; error: string | null };

const MOVED_ON = "This week has moved on. Refresh to save the new week.";
const SAVE_FAILED = "Couldn’t save to Spotify. Please try again.";
const CONNECTION_ENDED = "Your Spotify connection has ended. Connect it again in Settings.";
const CHOOSE_A_SONG = "Choose at least one song.";
const NAME_IT = "Give your playlist a name.";
const BAD_IMAGE = "That image couldn’t be used. Try another.";

export async function saveWeekToSpotify(previous: SaveWeekState, form: FormData): Promise<SaveWeekState> {
  void previous;
  try {
    const user = await getCurrentUser();
    if (!user) return { saved: null, error: SAVE_FAILED };
    const groupId = form.get("groupId");
    const target: WeekTarget = typeof groupId === "string" && groupId ? { kind: "group", groupId } : { kind: "feed" };
    const cover = form.get("cover");
    const outcome = await saveWeekFor(user.id, target, {
      revealAt: String(form.get("revealAt") ?? ""),
      name: String(form.get("name") ?? ""),
      isPublic: form.get("visibility") === "public",
      trackIds: form.getAll("trackId").filter((id): id is string => typeof id === "string"),
      cover: typeof cover === "string" && cover !== "" ? cover : null,
    });
    switch (outcome.kind) {
      case "ok":
        return { saved: { url: outcome.url, coverFailed: outcome.coverFailed }, error: null };
      case "stale":
        return { saved: null, error: MOVED_ON };
      case "expired":
        return { saved: null, error: CONNECTION_ENDED };
      case "empty":
        return { saved: null, error: CHOOSE_A_SONG };
      case "bad-name":
        return { saved: null, error: NAME_IT };
      case "bad-cover":
        return { saved: null, error: BAD_IMAGE };
      default:
        return { saved: null, error: SAVE_FAILED };
    }
  } catch (error) {
    console.error("Saving a week to Spotify failed:", error instanceof Error ? error.name : "unknown");
    return { saved: null, error: SAVE_FAILED };
  }
}

// Settings' "Disconnect": deletes their connection and its tokens. Only the
// secret key can touch spotify_connections, so it's done here, for the
// signed-in person only. (Spotify has no way for an app to give up its
// access; people can also remove Radia at spotify.com/account/apps.)
export async function disconnectSpotify(): Promise<{ disconnected: boolean }> {
  try {
    const user = await getCurrentUser();
    if (!user) return { disconnected: false };
    const { error } = await createAdminClient().from("spotify_connections").delete().eq("user_id", user.id);
    if (error) {
      console.error("Disconnecting Spotify failed:", error.code, error.message);
      return { disconnected: false };
    }
    return { disconnected: true };
  } catch (error) {
    console.error("Disconnecting Spotify failed:", error);
    return { disconnected: false };
  }
}
