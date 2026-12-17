import "server-only";
import { startServerTiming } from "@/features/analytics/server-timing";
import { spotifyOAuthSettings } from "@/features/spotify/config";
import { hasPlaylistAccess, topPlayed, type Play, type Suggestion } from "@/features/spotify/listening";
import { getSpotifyAccess } from "@/features/spotify/session";
import {
  getMyPlaylists,
  getPlaylistSongs,
  getRecentlyPlayed,
  type SpotifySongSummary,
} from "@/lib/music/providers/spotify";
import { MusicError, type LookupFailure, type SongSummary } from "@/lib/music/service";
import { createAdminClient } from "@/lib/supabase/admin";

// The song search's suggestions and playlists from a person's own Spotify
// (December 2026), and the hourly job that saves everyone's plays.
//
// - Only for someone connected, with the switch on. Spotify is asked with
//   their own token (getSpotifyAccess), never Radia's keys. Not connected,
//   switched off, or a connection that can't give a token: "hidden", and the
//   search looks as it always has.
// - Suggestions: their most played songs in the 7 days before now, from the
//   plays Radia saved (spotify_plays, by the job) merged with a live read of
//   their last 50 plays. If the live read fails, the saved plays alone.
// - Playlists need playlist-read-private, which older connections lack: they
//   get "reconnect" without Spotify being asked.
// - Each load that asks Spotify records one timing for the admin centre
//   (spotify-suggestions-server or spotify-playlists-server), "user" or the
//   failure's reason. Hidden and reconnect loads record none.

export type PlaylistSummary = { id: string; name: string; coverUrl: string | null; songs: number };

const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const PLAYLISTS_PAGE = 50;
const SONGS_PAGE = 100;
const PLAYLIST_ID = /^[0-9A-Za-z]{1,64}$/;

// Playlists owned by Spotify itself: it won't list their songs.
const SPOTIFY_OWNER = "spotify";

type Hidden = { kind: "hidden" };
const HIDDEN: Hidden = { kind: "hidden" };

// Why a Spotify call failed, as the lookups' reasons.
function reasonOf(error: unknown): LookupFailure {
  return error instanceof MusicError ? error.reason : new MusicError("Spotify failed", { cause: error }).reason;
}

// The person's own token, or null when they get nothing new.
async function tokenFor(userId: string): Promise<string | null> {
  const access = await getSpotifyAccess(userId);
  return access.kind === "token" ? access.token : null;
}

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

export async function getSuggestionsFor(
  userId: string,
  now: Date = new Date(),
): Promise<Hidden | { kind: "ok"; suggestions: Suggestion[] }> {
  const finished = startServerTiming("spotify-suggestions-server");
  const token = await tokenFor(userId);
  if (token === null) return HIDDEN;

  const [saved, live] = await Promise.all([
    savedPlays(userId, now),
    getRecentlyPlayed(token).then(
      (plays) => ({ ok: true as const, plays }),
      (error: unknown) => ({ ok: false as const, reason: reasonOf(error) }),
    ),
  ]);

  if (live.ok) {
    await finished(true, "user");
  } else {
    console.error("Reading someone's recent Spotify plays failed:", live.reason);
    await finished(false, live.reason);
  }
  // Live plays first, so a play in both keeps the live song's details.
  const plays: Play[] = live.ok ? [...live.plays, ...saved.plays] : saved.plays;
  return { kind: "ok", suggestions: await withDetails(userId, topPlayed(plays, now), saved.placeholders) };
}

// The plays Radia saved for the person in the 7 days before `now`, newest
// first. They're read a page at a time (the Data API answers at most 1000
// rows a request, and the job can save up to 50 an hour), and without the
// songs' details: those are fetched afterwards for the few suggested
// (withDetails). Each saved play's song is a placeholder until then. A read
// that fails counts as none (the live read may still give some).
const PAGE = 1000;
const MAX_PAGES = 10; // 7 days of at most 50 plays an hour is 8400

type SavedPlays = { plays: Play[]; placeholders: Set<SongSummary> };

async function savedPlays(userId: string, now: Date): Promise<SavedPlays> {
  const admin = createAdminClient();
  const saved: SavedPlays = { plays: [], placeholders: new Set() };
  const songs = new Map<string, SongSummary>();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await admin
      .from("spotify_plays")
      .select("played_at, spotify_track_id")
      .eq("user_id", userId)
      .gt("played_at", new Date(now.getTime() - WINDOW_MS).toISOString())
      .lte("played_at", now.toISOString())
      .order("played_at", { ascending: false })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) {
      console.error("Reading someone's saved Spotify plays failed:", error.code);
      return { plays: [], placeholders: new Set() };
    }
    for (const row of data ?? []) {
      if (typeof row.spotify_track_id !== "string" || typeof row.played_at !== "string") continue;
      let track = songs.get(row.spotify_track_id);
      if (!track) {
        track = { id: row.spotify_track_id, title: "", artists: "", album: "", coverSmallUrl: null, explicit: false };
        songs.set(row.spotify_track_id, track);
        saved.placeholders.add(track);
      }
      saved.plays.push({ playedAt: row.played_at, track });
    }
    if ((data ?? []).length < PAGE) break;
  }
  return saved;
}

// Fills in the details of suggested songs known only from saved plays, from
// each one's most recent saved play. One that can't be read is left out.
async function withDetails(userId: string, suggestions: Suggestion[], placeholders: Set<SongSummary>): Promise<Suggestion[]> {
  const admin = createAdminClient();
  const filled = await Promise.all(
    suggestions.map(async (suggestion): Promise<Suggestion | null> => {
      if (!placeholders.has(suggestion.track)) return suggestion;
      const { data, error } = await admin
        .from("spotify_plays")
        .select("spotify_track_id, track")
        .eq("user_id", userId)
        .eq("spotify_track_id", suggestion.track.id)
        .order("played_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) console.error("Reading a saved play's song failed:", error.code);
      const track = data ? storedSong(data.spotify_track_id, data.track) : null;
      return track ? { track, plays: suggestion.plays } : null;
    }),
  );
  return filled.filter((suggestion): suggestion is Suggestion => suggestion !== null);
}

// A saved play's song, checked, or null if it isn't one.
function storedSong(id: unknown, value: unknown): SongSummary | null {
  if (typeof id !== "string" || typeof value !== "object" || value === null) return null;
  const track = value as Record<string, unknown>;
  if (typeof track.title !== "string") return null;
  return {
    id,
    title: track.title,
    artists: typeof track.artists === "string" ? track.artists : "",
    album: typeof track.album === "string" ? track.album : "",
    coverSmallUrl: typeof track.coverSmallUrl === "string" ? track.coverSmallUrl : null,
    explicit: track.explicit === true,
  };
}

// ---------------------------------------------------------------------------
// Playlists
// ---------------------------------------------------------------------------

type Reconnect = { kind: "reconnect" };
type Failed = { kind: "failed" };

// Whether the person gets playlists: hidden, reconnect, or their token.
async function playlistAccess(userId: string): Promise<Hidden | Reconnect | { kind: "token"; token: string }> {
  if (!spotifyOAuthSettings()) return HIDDEN;
  const { data, error } = await createAdminClient()
    .from("spotify_connections")
    .select("scopes")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return HIDDEN;
  // A connection that can't give a token looks as if not connected, as for
  // the suggestions, whatever its permissions.
  const token = await tokenFor(userId);
  if (token === null) return HIDDEN;
  if (!hasPlaylistAccess(Array.isArray(data.scopes) ? data.scopes : [])) return { kind: "reconnect" };
  return { kind: "token", token };
}

export async function getPlaylistsFor(
  userId: string,
  offset: number,
): Promise<Hidden | Reconnect | { kind: "ok"; playlists: PlaylistSummary[]; next: number | null } | Failed> {
  const finished = startServerTiming("spotify-playlists-server");
  const access = await playlistAccess(userId);
  if (access.kind !== "token") return access;

  try {
    const page = await getMyPlaylists(access.token, Math.max(0, offset), PLAYLISTS_PAGE);
    await finished(true, "user");
    return {
      kind: "ok",
      playlists: page.playlists
        .filter((playlist) => playlist.ownerId !== SPOTIFY_OWNER)
        .map(({ id, name, coverUrl, songs }) => ({ id, name, coverUrl, songs })),
      next: page.next,
    };
  } catch (error) {
    const reason = reasonOf(error);
    console.error("Reading someone's Spotify playlists failed:", reason);
    await finished(false, reason);
    return { kind: "failed" };
  }
}

export async function getPlaylistSongsFor(
  userId: string,
  playlistId: string,
  offset: number,
): Promise<
  Hidden | Reconnect | { kind: "not-found" } | { kind: "ok"; name: string; songs: SongSummary[]; next: number | null } | Failed
> {
  const finished = startServerTiming("spotify-playlists-server");
  const access = await playlistAccess(userId);
  if (access.kind !== "token") return access;
  if (!PLAYLIST_ID.test(playlistId)) return { kind: "not-found" };

  try {
    const found = await getPlaylistSongs(access.token, playlistId, Math.max(0, offset), SONGS_PAGE);
    // Spotify answered, even if it won't list this one.
    await finished(true, "user");
    if (!found) return { kind: "not-found" };
    return { kind: "ok", name: found.name, songs: found.songs, next: found.next };
  } catch (error) {
    const reason = reasonOf(error);
    console.error("Reading a Spotify playlist's songs failed:", reason);
    await finished(false, reason);
    return { kind: "failed" };
  }
}

// ---------------------------------------------------------------------------
// The hourly job
// ---------------------------------------------------------------------------

type JobResult = { people: number; saved: number; failures: Record<LookupFailure, number> };

const noFailures = (): Record<LookupFailure, number> => ({ expired: 0, quota: 0, "rate-limited": 0, error: 0 });

// Saves each connected person's new plays (one read each, with their own
// token, after the newest play already saved for them), then records the
// run. One person's failure is counted and the others carry on. With the
// switch off it does nothing at all.
export async function savePlaysForEveryone(): Promise<JobResult> {
  const result: JobResult = { people: 0, saved: 0, failures: noFailures() };
  if (!spotifyOAuthSettings()) return result;

  const admin = createAdminClient();
  const { data: connections, error } = await admin.from("spotify_connections").select("user_id");
  if (error) throw new Error(`Reading the Spotify connections failed: ${error.code}`);

  for (const { user_id: userId } of connections ?? []) {
    result.people += 1;
    const outcome = await savePlaysFor(userId);
    if (typeof outcome === "number") result.saved += outcome;
    else if (outcome !== null) result.failures[outcome] += 1;
  }

  const { error: runError } = await admin.from("spotify_play_syncs").insert({
    people: result.people,
    plays_saved: result.saved,
    expired: result.failures.expired,
    quota: result.failures.quota,
    rate_limited: result.failures["rate-limited"],
    errors: result.failures.error,
  });
  if (runError) console.error("Recording the play-saving run failed:", runError.code);
  return result;
}

// How many new plays were saved for one person, their failure's reason, or
// null when they're no longer connected.
async function savePlaysFor(userId: string): Promise<number | LookupFailure | null> {
  const access = await getSpotifyAccess(userId);
  if (access.kind === "not-connected") return null;
  if (access.kind === "failed") return access.reason;

  const admin = createAdminClient();
  const { data: newest, error: readError } = await admin
    .from("spotify_plays")
    .select("played_at")
    .eq("user_id", userId)
    .order("played_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (readError) {
    console.error("Reading someone's newest saved play failed:", readError.code);
    return "error";
  }
  const after = newest ? Date.parse(String(newest.played_at)) : Number.NaN;

  let plays;
  try {
    plays = await getRecentlyPlayed(access.token, Number.isFinite(after) ? after : undefined);
  } catch (error) {
    const reason = reasonOf(error);
    console.error("Reading someone's recent Spotify plays failed:", reason);
    return reason;
  }

  const rows = plays
    .filter((play) => !Number.isFinite(after) || Date.parse(play.playedAt) > after)
    .map((play) => ({
      user_id: userId,
      played_at: new Date(play.playedAt).toISOString(),
      spotify_track_id: play.track.id,
      track: storedTrack(play.track),
    }));
  if (rows.length === 0) return 0;

  const { data: saved, error: saveError } = await admin
    .from("spotify_plays")
    .upsert(rows, { onConflict: "user_id,played_at", ignoreDuplicates: true })
    .select("played_at");
  if (saveError) {
    console.error("Saving someone's Spotify plays failed:", saveError.code);
    return "error";
  }
  return saved?.length ?? 0;
}

// What's kept of a played song (its ID is its own column). The table takes
// at most 2 KB of JSON, counted in bytes, so long names (in Japanese, say)
// are shortened until it fits; one song mustn't stop a person's plays being
// saved.
const MAX_TRACK_BYTES = 1900;

function storedTrack(song: SpotifySongSummary) {
  const track = {
    title: song.title.slice(0, 300),
    artists: song.artists.slice(0, 300),
    album: song.album.slice(0, 300),
    coverSmallUrl: song.coverSmallUrl && song.coverSmallUrl.length <= 500 ? song.coverSmallUrl : null,
    explicit: song.explicit,
  };
  const size = () => Buffer.byteLength(JSON.stringify(track), "utf8");
  while (size() > MAX_TRACK_BYTES) {
    const longest = (["title", "artists", "album"] as const).reduce((a, b) => (track[a].length >= track[b].length ? a : b));
    if (track[longest].length === 0) {
      track.coverSmallUrl = null;
      break;
    }
    track[longest] = Array.from(track[longest]).slice(0, Math.floor(Array.from(track[longest]).length / 2)).join("");
  }
  return track;
}
