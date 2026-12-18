"use server";

import { getCurrentUser } from "@/features/auth/current-user";
import { spotifyOAuthSettings } from "@/features/spotify/config";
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

// "Create in Spotify" on the Feed and a group's page.
export type SaveWeekState = { saved: { url: string; coverFailed: boolean } | null; error: string | null };

// Stub for /feature spotify-playlist-builder: replaced by the implementation.
export async function saveWeekToSpotify(previous: SaveWeekState, form: FormData): Promise<SaveWeekState> {
  void previous;
  void form;
  return undefined as unknown as SaveWeekState;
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
