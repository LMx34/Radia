import "server-only";
import { startServerTiming } from "@/features/analytics/server-timing";
import { getRevealTimes } from "@/features/reveal/times";
import { spotifyOAuthSettings } from "@/features/spotify/config";
import {
  WEEK_PLAYLIST_DESCRIPTION,
  checkCover,
  checkPlaylistName,
  chosenTrackUris,
  hasCoverUpload,
  hasPlaylistSaving,
  playlistUrl,
  weekPlaylistName,
  weekSongList,
  type WeekSong,
} from "@/features/spotify/save-week";
import { getSpotifyAccess } from "@/features/spotify/session";
import { isUuid } from "@/lib/ids";
import { createPlaylist, replacePlaylistSongs, uploadPlaylistCover } from "@/lib/music/providers/spotify";
import { MusicError, type LookupFailure } from "@/lib/music/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// "Create in Spotify" (December 2026): the latest revealed week as a new
// playlist in the person's own Spotify, from the Feed (every pick they can
// see) or a group's page (that group's picks), with the name, privacy, songs
// and cover they chose in the sheet.
//
// - Only for someone connected, with the switch on. Spotify is asked with
//   their own token (getSpotifyAccess), never Radia's keys.
// - The picks and their likes are read with the person's own login, so
//   row-level security decides what can be listed and sent: never a pick they
//   couldn't see on the Feed. Only song IDs, their chosen name, the
//   description, public or private and their cover go to Spotify.
// - Every creation makes a new playlist. The playlists the earlier "one per
//   week" saving remembered (spotify_week_playlists) are left alone.
// - The cover needs ugc-image-upload. Without it a cover is ignored; with it,
//   a failed upload still leaves the playlist made (coverFailed).
// - Each successful creation is logged (spotify_week_saves) and each save that
//   asks Spotify records a spotify-save-week-server timing ("user" or the
//   failure's reason), for the admin centre.

export type WeekTarget = { kind: "feed" } | { kind: "group"; groupId: string };

export type WeekSaveStatus =
  | { kind: "hidden" }
  | { kind: "reconnect" }
  | { kind: "ready"; revealAt: string; defaultName: string; songs: WeekSong[]; canUploadCover: boolean };

export type WeekSaveRequest = { revealAt: string; name: string; isPublic: boolean; trackIds: string[]; cover: string | null };

export type WeekSaveOutcome =
  | { kind: "hidden" }
  | { kind: "reconnect" }
  | { kind: "stale" }
  | { kind: "empty" }
  | { kind: "bad-name" }
  | { kind: "bad-cover" }
  | { kind: "ok"; url: string; coverFailed: boolean }
  | { kind: "expired" }
  | { kind: "failed" };

const HIDDEN = { kind: "hidden" } as const;
const RECONNECT = { kind: "reconnect" } as const;

// Why a Spotify call failed, as the lookups' reasons.
function reasonOf(error: unknown): LookupFailure {
  return error instanceof MusicError ? error.reason : new MusicError("Spotify failed", { cause: error }).reason;
}

type Connection = { kind: "none" } | { kind: "reconnect" } | { kind: "connected"; canUploadCover: boolean };

// The person's connection, as far as creating needs it: none (hidden),
// without playlist permission (reconnect), or connected, with or without the
// cover's permission.
async function connectionFor(userId: string): Promise<Connection> {
  if (!spotifyOAuthSettings()) return { kind: "none" };
  const { data, error } = await createAdminClient()
    .from("spotify_connections")
    .select("scopes")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) console.error("Reading a Spotify connection failed:", error.code);
  if (error || !data) return { kind: "none" };
  const scopes: string[] = Array.isArray(data.scopes) ? data.scopes : [];
  if (!hasPlaylistSaving(scopes)) return { kind: "reconnect" };
  return { kind: "connected", canUploadCover: hasCoverUpload(scopes) };
}

// The week's songs for the target, with whether the person liked each, read
// with the person's own login, and the group's name. Null when the target
// isn't theirs to save (a group they aren't in) or reading failed.
async function weekSongs(
  userId: string,
  target: WeekTarget,
  revealAt: string,
): Promise<{ songs: WeekSong[]; groupName: string | null } | null> {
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
    .select("id, spotify_track_id, track_name, artist_name, album_art_url, created_at")
    .eq("reveal_at", revealAt);
  if (members) query = query.in("user_id", members);
  // The Feed's order: when each person first picked.
  const { data: picks, error } = await query.order("created_at", { ascending: true });
  if (error) {
    console.error("Reading the week's picks to save to Spotify failed:", error.code);
    return null;
  }
  const rows = picks ?? [];

  // Their own likes on these picks only.
  let liked = new Set<string>();
  if (rows.length > 0) {
    const { data: likes, error: likesError } = await supabase
      .from("likes")
      .select("pick_id")
      .eq("user_id", userId)
      .in(
        "pick_id",
        rows.map((row) => row.id),
      );
    // Without the likes the list still works, just with no hearts.
    if (likesError) console.error("Reading likes to save to Spotify failed:", likesError.code);
    liked = new Set((likes ?? []).map((row) => row.pick_id));
  }
  return { songs: weekSongList(rows, liked), groupName };
}

const groupIdOf = (target: WeekTarget) => (target.kind === "group" ? target.groupId : null);

// What the Feed's or a group page's button and sheet get.
export async function getWeekSaveStatus(userId: string, target: WeekTarget): Promise<WeekSaveStatus> {
  const connection = await connectionFor(userId);
  if (connection.kind === "none") return HIDDEN;
  // Nothing to save shows nothing, not even the reconnect link.
  const { previous } = await getRevealTimes();
  const revealAt = new Date(previous).toISOString();
  const week = await weekSongs(userId, target, revealAt);
  if (!week || week.songs.length === 0) return HIDDEN;
  if (connection.kind === "reconnect") return RECONNECT;
  const access = await getSpotifyAccess(userId);
  if (access.kind !== "token") return HIDDEN;
  return {
    kind: "ready",
    revealAt,
    defaultName: weekPlaylistName(revealAt, week.groupName),
    songs: week.songs,
    canUploadCover: connection.canUploadCover,
  };
}

// Makes the playlist the sheet asked for, for the week the page showed
// (request.revealAt), if it's still the latest.
export async function saveWeekFor(userId: string, target: WeekTarget, request: WeekSaveRequest): Promise<WeekSaveOutcome> {
  const finished = startServerTiming("spotify-save-week-server");
  const connection = await connectionFor(userId);
  if (connection.kind === "none") return HIDDEN;
  if (connection.kind === "reconnect") return RECONNECT;

  const name = checkPlaylistName(request.name);
  if (!name.ok) return { kind: "bad-name" };
  if (request.cover !== null && !checkCover(request.cover)) return { kind: "bad-cover" };
  // A cover from a connection that may not upload one is left out.
  const cover = connection.canUploadCover ? request.cover : null;

  const { previous } = await getRevealTimes();
  if (Date.parse(request.revealAt) !== previous) return { kind: "stale" };
  const week = new Date(previous).toISOString();

  const songs = await weekSongs(userId, target, week);
  if (!songs) return target.kind === "group" ? HIDDEN : { kind: "failed" };
  const uris = chosenTrackUris(songs.songs, request.trackIds);
  if (uris.length === 0) return { kind: "empty" };

  const access = await getSpotifyAccess(userId);
  if (access.kind === "not-connected") return HIDDEN;
  if (access.kind === "failed") {
    // Refreshing the token asked Spotify, so it's timed too.
    await finished(false, access.reason);
    return access.reason === "expired" ? { kind: "expired" } : { kind: "failed" };
  }
  const token = access.token;

  let playlistId: string;
  try {
    ({ id: playlistId } = await createPlaylist(token, name.name, WEEK_PLAYLIST_DESCRIPTION, request.isPublic));
    if ((await replacePlaylistSongs(token, playlistId, uris)) === "not-found") throw new Error("A new playlist went missing");
  } catch (error) {
    const reason = reasonOf(error);
    console.error("Saving a week to Spotify failed:", reason);
    await finished(false, reason);
    return reason === "expired" ? { kind: "expired" } : { kind: "failed" };
  }

  // The cover last: if it fails, the playlist is still made.
  let coverFailed = false;
  if (cover !== null) {
    try {
      await uploadPlaylistCover(token, playlistId, cover);
    } catch (error) {
      console.error("Adding a playlist cover on Spotify failed:", reasonOf(error));
      coverFailed = true;
    }
  }

  await logSave(userId, target, week);
  await finished(true, "user");
  return { kind: "ok", url: playlistUrl(playlistId), coverFailed };
}

// Logs a successful creation. A failure here is only logged: the playlist is
// made either way.
async function logSave(userId: string, target: WeekTarget, revealAt: string) {
  const { error } = await createAdminClient().from("spotify_week_saves").insert({
    user_id: userId,
    reveal_at: revealAt,
    group_id: groupIdOf(target),
    target: target.kind,
    created: true,
  });
  if (error) console.error("Logging a save to Spotify failed:", error.code);
}
