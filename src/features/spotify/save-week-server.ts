import "server-only";
import { startServerTiming } from "@/features/analytics/server-timing";
import { getRevealTimes } from "@/features/reveal/times";
import { spotifyOAuthSettings } from "@/features/spotify/config";
import {
  WEEK_PLAYLIST_DESCRIPTION,
  hasPlaylistSaving,
  playlistUrl,
  weekPlaylistName,
  weekTrackUris,
} from "@/features/spotify/save-week";
import { getSpotifyAccess } from "@/features/spotify/session";
import { isUuid } from "@/lib/ids";
import { createPrivatePlaylist, isPlaylistInLibrary, replacePlaylistSongs } from "@/lib/music/providers/spotify";
import { MusicError, type LookupFailure } from "@/lib/music/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Saving the latest revealed week as a private playlist in the person's own
// Spotify (December 2026), from the Feed (every pick they can see) or a
// group's page (that group's picks).
//
// - Only for someone connected, with the switch on. Spotify is asked with
//   their own token (getSpotifyAccess), never Radia's keys.
// - The picks are read with the person's own login, so row-level security
//   decides what goes to Spotify: never a pick they couldn't see on the Feed.
//   Only song IDs, the date, "Radia" and a group's name are sent.
// - One playlist per person, week and target (spotify_week_playlists,
//   server-only): made the first time, its songs replaced after. If they've
//   deleted it in Spotify (no longer in their library, or a 404), a new one
//   is made and remembered instead. It's remembered as soon as it's made, so
//   a failure setting its songs doesn't leave a second one next time.
// - Each successful save is logged (spotify_week_saves) and each save that
//   asks Spotify records a spotify-save-week-server timing ("user" or the
//   failure's reason), for the admin centre.

export type WeekTarget = { kind: "feed" } | { kind: "group"; groupId: string };

export type WeekSaveStatus =
  | { kind: "hidden" }
  | { kind: "reconnect" }
  | { kind: "ready"; revealAt: string; saved: { url: string } | null };

export type WeekSaveOutcome =
  | { kind: "hidden" }
  | { kind: "reconnect" }
  | { kind: "stale" }
  | { kind: "empty" }
  | { kind: "ok"; url: string; created: boolean }
  | { kind: "expired" }
  | { kind: "failed" };

const HIDDEN = { kind: "hidden" } as const;
const RECONNECT = { kind: "reconnect" } as const;

// Why a Spotify call failed, as the lookups' reasons.
function reasonOf(error: unknown): LookupFailure {
  return error instanceof MusicError ? error.reason : new MusicError("Spotify failed", { cause: error }).reason;
}

// The person's connection, as far as saving needs it: none (hidden), without
// the permission (reconnect), or connected.
async function connectionFor(userId: string): Promise<"none" | "reconnect" | "connected"> {
  if (!spotifyOAuthSettings()) return "none";
  const { data, error } = await createAdminClient()
    .from("spotify_connections")
    .select("scopes")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) console.error("Reading a Spotify connection failed:", error.code);
  if (error || !data) return "none";
  return hasPlaylistSaving(Array.isArray(data.scopes) ? data.scopes : []) ? "connected" : "reconnect";
}

// The week's songs for the target, as Spotify URIs, read with the person's own
// login, and the group's name. Null when the target isn't theirs to save (a
// group they aren't in) or reading failed.
async function weekSongs(
  userId: string,
  target: WeekTarget,
  revealAt: string,
): Promise<{ uris: string[]; groupName: string | null } | null> {
  const supabase = await createClient();
  let members: string[] | null = null;
  let groupName: string | null = null;
  if (target.kind === "group") {
    if (!isUuid(target.groupId)) return null;
    const { data: group, error } = await supabase
      .from("groups")
      .select("id, name, group_members(user_id)")
      .eq("id", target.groupId)
      .maybeSingle();
    if (error) console.error("Reading a group to save to Spotify failed:", error.code);
    if (error || !group) return null;
    members = (group.group_members ?? []).map((member) => member.user_id);
    if (!members.includes(userId)) return null;
    groupName = group.name;
  }

  let query = supabase
    .from("picks")
    .select("spotify_track_id, created_at")
    .eq("reveal_at", revealAt);
  if (members) query = query.in("user_id", members);
  // The Feed's order: when each person first picked.
  const { data, error } = await query.order("created_at", { ascending: true });
  if (error) {
    console.error("Reading the week's picks to save to Spotify failed:", error.code);
    return null;
  }
  return { uris: weekTrackUris(data ?? []), groupName };
}

// The remembered playlist for the person, week and target, if any.
async function rememberedPlaylist(userId: string, target: WeekTarget, revealAt: string): Promise<string | null> {
  let query = createAdminClient()
    .from("spotify_week_playlists")
    .select("playlist_id")
    .eq("user_id", userId)
    .eq("reveal_at", revealAt);
  query = target.kind === "group" ? query.eq("group_id", target.groupId) : query.is("group_id", null);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(`Reading a remembered playlist failed: ${error.code}`);
  return data?.playlist_id ?? null;
}

const groupIdOf = (target: WeekTarget) => (target.kind === "group" ? target.groupId : null);

// Remembers a newly made playlist: replacing the old one's row when there was
// one, otherwise adding a row. If another save added one meanwhile (two quick
// taps), that one is kept and used.
async function remember(userId: string, target: WeekTarget, revealAt: string, playlistId: string, replacing: boolean): Promise<string> {
  const admin = createAdminClient();
  const now = new Date().toISOString();
  if (replacing) {
    let update = admin
      .from("spotify_week_playlists")
      .update({ playlist_id: playlistId, updated_at: now })
      .eq("user_id", userId)
      .eq("reveal_at", revealAt);
    update = target.kind === "group" ? update.eq("group_id", target.groupId) : update.is("group_id", null);
    const { error } = await update;
    if (error) throw new Error(`Remembering a playlist failed: ${error.code}`);
    return playlistId;
  }
  const { error } = await admin.from("spotify_week_playlists").insert({
    user_id: userId,
    reveal_at: revealAt,
    group_id: groupIdOf(target),
    playlist_id: playlistId,
    created_at: now,
    updated_at: now,
  });
  if (error?.code === "23505") return (await rememberedPlaylist(userId, target, revealAt)) ?? playlistId;
  if (error) throw new Error(`Remembering a playlist failed: ${error.code}`);
  return playlistId;
}

// What the Feed's or a group page's button shows.
export async function getWeekSaveStatus(userId: string, target: WeekTarget): Promise<WeekSaveStatus> {
  const connection = await connectionFor(userId);
  if (connection === "none") return HIDDEN;
  // Nothing to save shows nothing, not even the reconnect link.
  const { previous } = await getRevealTimes();
  const revealAt = new Date(previous).toISOString();
  const songs = await weekSongs(userId, target, revealAt);
  if (!songs || songs.uris.length === 0) return HIDDEN;
  if (connection === "reconnect") return RECONNECT;
  const access = await getSpotifyAccess(userId);
  if (access.kind !== "token") return HIDDEN;
  try {
    const playlistId = await rememberedPlaylist(userId, target, revealAt);
    return { kind: "ready", revealAt, saved: playlistId ? { url: playlistUrl(playlistId) } : null };
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Reading a remembered playlist failed");
    return { kind: "ready", revealAt, saved: null };
  }
}

// Saves the week the page showed (revealAt), if it's still the latest.
export async function saveWeekFor(userId: string, target: WeekTarget, revealAt: string): Promise<WeekSaveOutcome> {
  const finished = startServerTiming("spotify-save-week-server");
  const connection = await connectionFor(userId);
  if (connection === "none") return HIDDEN;
  if (connection === "reconnect") return RECONNECT;

  const { previous } = await getRevealTimes();
  if (Date.parse(revealAt) !== previous) return { kind: "stale" };
  const week = new Date(previous).toISOString();

  const songs = await weekSongs(userId, target, week);
  if (!songs) return target.kind === "group" ? HIDDEN : { kind: "failed" };
  if (songs.uris.length === 0) return { kind: "empty" };

  const access = await getSpotifyAccess(userId);
  if (access.kind === "not-connected") return HIDDEN;
  if (access.kind === "failed") {
    // Refreshing the token asked Spotify, so it's timed too.
    await finished(false, access.reason);
    return access.reason === "expired" ? { kind: "expired" } : { kind: "failed" };
  }
  const token = access.token;

  try {
    let playlistId = await rememberedPlaylist(userId, target, week);
    // Whether a row is remembered for this week and target, to replace.
    let hasRow = playlistId !== null;
    let created = false;
    if (playlistId !== null && !(await isPlaylistInLibrary(token, playlistId))) playlistId = null;

    const makeOne = async () => {
      const made = await createPrivatePlaylist(token, weekPlaylistName(week, songs.groupName), WEEK_PLAYLIST_DESCRIPTION);
      const kept = await remember(userId, target, week, made.id, hasRow);
      hasRow = true;
      // Another save of the same week (another tab or device) remembered its
      // playlist first: that one is used, and this save counts as an update.
      created = kept === made.id;
      return kept;
    };

    if (playlistId === null) playlistId = await makeOne();
    if ((await replacePlaylistSongs(token, playlistId, songs.uris)) === "not-found") {
      playlistId = await makeOne();
      if ((await replacePlaylistSongs(token, playlistId, songs.uris)) === "not-found") throw new Error("A new playlist went missing");
    }

    await logSave(userId, target, week, created, playlistId);
    await finished(true, "user");
    return { kind: "ok", url: playlistUrl(playlistId), created };
  } catch (error) {
    const reason = reasonOf(error);
    console.error("Saving a week to Spotify failed:", reason);
    await finished(false, reason);
    return reason === "expired" ? { kind: "expired" } : { kind: "failed" };
  }
}

// Logs a successful save, and marks the remembered playlist as updated. A
// failure here is only logged: the playlist is saved either way.
async function logSave(userId: string, target: WeekTarget, revealAt: string, created: boolean, playlistId: string) {
  const admin = createAdminClient();
  const { error } = await admin.from("spotify_week_saves").insert({
    user_id: userId,
    reveal_at: revealAt,
    group_id: groupIdOf(target),
    target: target.kind,
    created,
  });
  if (error) console.error("Logging a save to Spotify failed:", error.code);
  if (!created) {
    let update = admin
      .from("spotify_week_playlists")
      .update({ updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("reveal_at", revealAt)
      .eq("playlist_id", playlistId);
    update = target.kind === "group" ? update.eq("group_id", target.groupId) : update.is("group_id", null);
    const { error: updateError } = await update;
    if (updateError) console.error("Marking a playlist as updated failed:", updateError.code);
  }
}
