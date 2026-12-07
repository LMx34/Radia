import { z } from "zod";

// A song's details as stored in picks.music: a versioned JSON object, so its
// shape can grow without a database change for every new field.
//
// Every stored object carries `v`. To change the shape:
//   1. add a schema for the new version (SongDetailsV2) next to V1;
//   2. add it to `anyVersion`;
//   3. add an upgrade from the previous version in `upgrade()`;
//   4. bump SONG_DETAILS_VERSION and point SongDetailsData at the new type.
// Older rows are then upgraded as they're read, and new ones are written in
// the latest version.
//
// Data read from the database is never trusted: `parse` checks every field,
// and every address must be https on a host we expect, so nothing stored here
// can point the app (or someone's browser) somewhere else.

export const SONG_DETAILS_VERSION = 2;

// Where each kind of address may point.
const HOSTS = {
  cover: ["i.scdn.co"],
  spotify: ["open.spotify.com"],
  appleMusic: ["music.apple.com", "itunes.apple.com"],
  deezer: ["www.deezer.com", "deezer.com"],
  itunesPreview: ["audio-ssl.itunes.apple.com"],
};

const MAX_URL_LENGTH = 1000;

function httpsUrlOn(hosts: string[]) {
  return z
    .string()
    .max(MAX_URL_LENGTH)
    .refine((value) => {
      try {
        const url = new URL(value);
        return url.protocol === "https:" && hosts.includes(url.hostname);
      } catch {
        return false;
      }
    }, `must be an https address on ${hosts.join(" or ")}`);
}

const deezerId = z.string().regex(/^\d{1,20}$/);

const SongDetailsV1 = z.object({
  v: z.literal(1),
  spotifyId: z.string().min(1).max(64),
  title: z.string().min(1),
  artists: z.array(z.string().min(1)).min(1),
  album: z.string(),
  durationMs: z.number().int().nonnegative().nullable(),
  isrc: z.string().min(1).max(20).nullable(),
  cover: z.object({ large: httpsUrlOn(HOSTS.cover), small: httpsUrlOn(HOSTS.cover) }).nullable(),
  links: z.object({
    spotify: httpsUrlOn(HOSTS.spotify),
    appleMusic: httpsUrlOn(HOSTS.appleMusic).nullable(),
    deezer: httpsUrlOn(HOSTS.deezer).nullable(),
  }),
  previews: z.object({
    itunes: httpsUrlOn(HOSTS.itunesPreview).nullable(),
    deezerId: deezerId.nullable(),
  }),
});

// Version 2 (December 2026) adds whether Spotify marks the song explicit, or
// null when that isn't known (picks saved before it, until
// `npm run explicit:backfill` fills it in).
const SongDetailsV2 = SongDetailsV1.extend({
  v: z.literal(2),
  explicit: z.boolean().nullable(),
});

// Every version that can be read. Add new versions here.
const anyVersion = z.discriminatedUnion("v", [SongDetailsV1, SongDetailsV2]);

export type SongDetailsData = z.infer<typeof SongDetailsV2>;
export type SongPreviews = SongDetailsData["previews"];

// Brings any readable version up to the latest.
function upgrade(data: z.infer<typeof anyVersion>): SongDetailsData {
  if (data.v === 1) return { ...data, v: 2, explicit: null };
  return data;
}

// Checks single values before they're combined into a SongDetails, so one
// provider's odd answer can be dropped without losing the rest.
export const isValid = {
  cover: (value: unknown) => SongDetailsV1.shape.cover.safeParse(value).success,
  appleMusicLink: (value: unknown) => SongDetailsV1.shape.links.shape.appleMusic.safeParse(value).success,
  deezerLink: (value: unknown) => SongDetailsV1.shape.links.shape.deezer.safeParse(value).success,
  itunesPreview: (value: unknown) => SongDetailsV1.shape.previews.shape.itunes.safeParse(value).success,
  deezerId: (value: unknown) => SongDetailsV1.shape.previews.shape.deezerId.safeParse(value).success,
};

// Song details that don't pass the checks.
export class MusicDataError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "MusicDataError";
  }
}

export class SongDetails {
  readonly #data: SongDetailsData;

  private constructor(data: SongDetailsData) {
    this.#data = data;
  }

  // Reads stored details (any version, upgraded to the latest), or null if
  // they're missing, from an unknown version, or don't pass the checks.
  static parse(json: unknown): SongDetails | null {
    const result = anyVersion.safeParse(json);
    if (!result.success) {
      if (json !== null && json !== undefined) {
        console.warn("Stored song details couldn't be read:", z.prettifyError(result.error));
      }
      return null;
    }
    return new SongDetails(upgrade(result.data));
  }

  // New details in the latest version. Throws a MusicDataError if they don't
  // pass the checks.
  static create(data: Omit<SongDetailsData, "v">): SongDetails {
    const result = SongDetailsV2.safeParse({ ...data, v: SONG_DETAILS_VERSION });
    if (!result.success) {
      throw new MusicDataError(`Invalid song details: ${z.prettifyError(result.error)}`, { cause: result.error });
    }
    return new SongDetails(result.data);
  }

  // Details built from a pick's older columns, for picks saved before
  // picks.music existed. Null if they don't pass the checks.
  static fromLegacyColumns(row: {
    spotify_track_id: string;
    track_name: string;
    artist_name: string;
    album_name: string | null;
    album_art_url: string | null;
    spotify_url: string;
    preview_url: string | null;
  }): SongDetails | null {
    const result = SongDetailsV2.safeParse({
      v: SONG_DETAILS_VERSION,
      spotifyId: row.spotify_track_id,
      title: row.track_name,
      artists: row.artist_name.split(", ").filter(Boolean),
      album: row.album_name ?? "",
      durationMs: null,
      isrc: null,
      cover: row.album_art_url ? { large: row.album_art_url, small: row.album_art_url } : null,
      links: { spotify: row.spotify_url, appleMusic: null, deezer: null },
      previews: { itunes: row.preview_url, deezerId: null },
      explicit: null,
    });
    return result.success ? new SongDetails(result.data) : null;
  }

  get spotifyId() {
    return this.#data.spotifyId;
  }
  get title() {
    return this.#data.title;
  }
  get artists() {
    return [...this.#data.artists];
  }
  // The artists as one line, as picks.artist_name has them.
  get artistLine() {
    return this.#data.artists.join(", ");
  }
  get album() {
    return this.#data.album;
  }
  get durationMs() {
    return this.#data.durationMs;
  }
  get isrc() {
    return this.#data.isrc;
  }
  get cover() {
    return this.#data.cover ? { ...this.#data.cover } : null;
  }
  get links() {
    return { ...this.#data.links };
  }
  get previews() {
    return { ...this.#data.previews };
  }
  // Whether Spotify marks the song explicit, or null when it isn't known.
  get explicit() {
    return this.#data.explicit;
  }

  // The addresses to play the preview from, in the order to try them: Apple's
  // first, then Deezer's through Radia's own route (Deezer's addresses expire,
  // so the route fetches a fresh one each time).
  previewSources(): string[] {
    const sources: string[] = [];
    if (this.#data.previews.itunes) sources.push(this.#data.previews.itunes);
    if (this.#data.previews.deezerId) sources.push(`/api/previews/deezer/${this.#data.previews.deezerId}`);
    return sources;
  }

  // Apple's preview, the only kind picks.preview_url may hold.
  itunesPreviewUrl(): string | null {
    return this.#data.previews.itunes;
  }

  toJSON(): SongDetailsData {
    return structuredClone(this.#data);
  }
}

// Whether to show a pick's "explicit" badge: only when its stored details
// say so.
export function isExplicitPick(row: { music: unknown }): boolean {
  return SongDetails.parse(row.music)?.explicit === true;
}

// The previews to try for a pick: from its stored details if they can be
// read, otherwise its older preview_url column.
export function previewSourcesForPick(row: { music: unknown; preview_url: string | null }): string[] {
  const details = SongDetails.parse(row.music);
  if (details) return details.previewSources();
  return row.preview_url ? [row.preview_url] : [];
}
