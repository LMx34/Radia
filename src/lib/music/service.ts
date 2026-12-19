import { isValid, MusicDataError, SongDetails } from "@/lib/music/schema";
import { deezerSource } from "@/lib/music/providers/deezer";
import { itunesSource } from "@/lib/music/providers/itunes";
import { spotifyCatalogue } from "@/lib/music/providers/spotify";

// The one place the app asks about songs. The rest of the codebase uses
// `music` (search, getSong) and SongDetails, and never calls Spotify, iTunes
// or Deezer directly, so the providers behind it can change.
//
// - The catalogue (Spotify) gives search results and a song's details.
// - The sources (iTunes, then Deezer) add previews and links. They're all
//   asked at once; each value comes from the first source, in order, that
//   gives it. A source that fails counts as finding nothing, so one being
//   down never stops a pick being saved, and the other's preview is kept.

export type CatalogueSong = {
  id: string;
  title: string;
  artists: string[];
  album: string;
  durationMs: number | null;
  isrc: string | null;
  cover: { large: string; small: string } | null;
  spotifyUrl: string;
  explicit: boolean | null; // null when the catalogue doesn't say
};

// A search result, as the picker shows it. `explicit` is true only when the
// catalogue says so.
export type SongSummary = {
  id: string;
  title: string;
  artists: string;
  album: string;
  coverSmallUrl: string | null;
  explicit: boolean;
};

// Always asked with a person's own Spotify access token: Radia has no
// Spotify keys of its own.
export interface Catalogue {
  search(query: string, userToken: string): Promise<CatalogueSong[]>;
  getSong(id: string, userToken: string): Promise<CatalogueSong | null>;
}

export type SourceResult = {
  previews?: { itunes?: string | null; deezerId?: string | null };
  links?: { appleMusic?: string | null; deezer?: string | null };
};

export interface MusicSource {
  name: string;
  find(song: CatalogueSong): Promise<SourceResult | null>;
}

// Why a lookup failed, for the admin centre:
// - expired: the person's Spotify token was refused (401), or their
//   connection couldn't give one any more;
// - quota: Spotify's 429 with reason QUOTA_EXCEEDED (the developer account's
//   quota is used up);
// - rate-limited: any other 429 (too many at once);
// - error: anything else (network, 5xx, 403, an unusable answer).
export type LookupFailure = "expired" | "quota" | "rate-limited" | "error";

// The catalogue couldn't be reached, or answered with something unusable.
// `reason` is worked out from the cause, unless it's given.
export class MusicError extends Error {
  readonly reason: LookupFailure;

  constructor(message: string, options?: { cause?: unknown; reason?: LookupFailure }) {
    super(message, options);
    this.name = "MusicError";
    this.reason = options?.reason ?? failureOf(options?.cause);
  }
}

// The reason for a catalogue's error. Spotify's errors (SpotifyError) carry
// the HTTP status and the body Spotify sent; they're recognised by shape, so
// this file doesn't depend on the provider.
function failureOf(cause: unknown): LookupFailure {
  if (typeof cause !== "object" || cause === null) return "error";
  const { status, details } = cause as { status?: unknown; details?: unknown };
  if (status === 401) return "expired";
  if (status === 429) return quotaReason(details) ? "quota" : "rate-limited";
  return "error";
}

// Spotify puts the reason in the error object ({ error: { reason } }), and
// its docs also show it at the top level ({ reason }).
function quotaReason(details: unknown): boolean {
  if (typeof details !== "object" || details === null) return false;
  const body = details as { reason?: unknown; error?: unknown };
  if (body.reason === "QUOTA_EXCEEDED") return true;
  const inner = body.error;
  return typeof inner === "object" && inner !== null && (inner as { reason?: unknown }).reason === "QUOTA_EXCEEDED";
}

// A song's previews: Apple's address, and Deezer's track ID (played through
// /api/previews/deezer/<id> or /api/previews/song/<id>, as its addresses expire).
export type SongPreviews = { itunes: string | null; deezerId: string | null };

type Extras = {
  previews: SongPreviews;
  links: { appleMusic: string | null; deezer: string | null };
};

export class MusicService {
  readonly #catalogue: Catalogue;
  readonly #sources: MusicSource[];

  constructor(options: { catalogue: Catalogue; sources: MusicSource[] }) {
    this.#catalogue = options.catalogue;
    this.#sources = [...options.sources];
  }

  // Every lookup needs `userToken`, the person's own Spotify access token.
  // Without one (missing or empty) it fails with a MusicError before anything
  // is asked: not Spotify, iTunes or Deezer.
  async search(query: string, options: { userToken: string }): Promise<SongSummary[]> {
    const userToken = requireToken(options);
    let songs: CatalogueSong[];
    try {
      songs = await this.#catalogue.search(query, userToken);
    } catch (error) {
      throw new MusicError("Song search failed", { cause: error });
    }
    return songs.map((song) => ({
      id: song.id,
      title: song.title,
      artists: song.artists.join(", "),
      album: song.album,
      coverSmallUrl: song.cover?.small ?? null,
      explicit: song.explicit === true,
    }));
  }

  // A song's full details, or null if the catalogue has no such song. Pass the
  // pick's `previous` details to keep the previews and links already found
  // for the same song, rather than asking the sources again.
  async getSong(id: string, options: { userToken: string; previous?: SongDetails | null }): Promise<SongDetails | null> {
    const userToken = requireToken(options);
    let song: CatalogueSong | null;
    try {
      song = await this.#catalogue.getSong(id, userToken);
    } catch (error) {
      throw new MusicError("Song lookup failed", { cause: error });
    }
    if (!song) return null;

    const previous = options.previous;
    const reuse =
      previous && previous.spotifyId === song.id && (previous.previews.itunes !== null || previous.previews.deezerId !== null);
    const extras: Extras = reuse
      ? { previews: previous.previews, links: { appleMusic: previous.links.appleMusic, deezer: previous.links.deezer } }
      : await this.#findExtras(song);

    try {
      return SongDetails.create({
        spotifyId: song.id,
        title: song.title,
        artists: song.artists,
        album: song.album,
        durationMs: song.durationMs,
        isrc: song.isrc,
        // An unexpected cover address is dropped rather than failing the song.
        cover: isValid.cover(song.cover) ? song.cover : null,
        links: { spotify: song.spotifyUrl, ...extras.links },
        previews: extras.previews,
        explicit: song.explicit,
      });
    } catch (error) {
      if (error instanceof MusicDataError) {
        throw new MusicError("The catalogue's answer for this song couldn't be used", { cause: error });
      }
      throw error;
    }
  }

  // Just a song's previews, for playing a search result before it's picked,
  // or null if the catalogue has no such song. Nothing is stored.
  async findPreviews(id: string, options: { userToken: string }): Promise<SongPreviews | null> {
    const userToken = requireToken(options);
    let song: CatalogueSong | null;
    try {
      song = await this.#catalogue.getSong(id, userToken);
    } catch (error) {
      throw new MusicError("Song lookup failed", { cause: error });
    }
    if (!song) return null;
    return (await this.#findExtras(song)).previews;
  }

  // Asks every source at once. Each value comes from the first source, in
  // order, that gives a valid one.
  async #findExtras(song: CatalogueSong): Promise<Extras> {
    const results = await Promise.all(this.#sources.map((source) => askSource(source, song)));
    const first = (pick: (result: SourceResult) => unknown, valid: (value: unknown) => boolean) => {
      for (const result of results) {
        const value = result && pick(result);
        if (value !== null && value !== undefined && valid(value)) return value as string;
      }
      return null;
    };
    return {
      previews: {
        itunes: first((result) => result.previews?.itunes, isValid.itunesPreview),
        deezerId: first((result) => result.previews?.deezerId, isValid.deezerId),
      },
      links: {
        appleMusic: first((result) => result.links?.appleMusic, isValid.appleMusicLink),
        deezer: first((result) => result.links?.deezer, isValid.deezerLink),
      },
    };
  }
}

// The person's token, or a MusicError if there isn't one.
function requireToken(options: { userToken?: unknown } | undefined): string {
  const token = options?.userToken;
  if (typeof token !== "string" || token === "") {
    throw new MusicError("A person's Spotify token is needed");
  }
  return token;
}

// A source's answer, or null if it fails in any way.
async function askSource(source: MusicSource, song: CatalogueSong): Promise<SourceResult | null> {
  try {
    return await source.find(song);
  } catch (error) {
    console.warn(`Looking up a song on ${source.name} failed:`, error);
    return null;
  }
}

// The app's music service: Spotify (with the person's own token) for search and details, then iTunes and
// Deezer for previews and links (iTunes first).
export const music = new MusicService({ catalogue: spotifyCatalogue, sources: [itunesSource, deezerSource] });
