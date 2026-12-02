// Stub for /feature music-service: replaced by the implementation.

export const SONG_DETAILS_VERSION = 1;

export type SongPreviews = { itunes: string | null; deezerId: string | null };

export type SongDetailsData = {
  v: 1;
  spotifyId: string;
  title: string;
  artists: string[];
  album: string;
  durationMs: number | null;
  isrc: string | null;
  cover: { large: string; small: string } | null;
  links: { spotify: string; appleMusic: string | null; deezer: string | null };
  previews: SongPreviews;
};

// Stub for /feature music-service: replaced by the implementation.
export class MusicDataError extends Error {
  constructor(message = "") {
    super(message);
    this.name = "MusicDataError";
  }
}

// Stub for /feature music-service: replaced by the implementation.
export class SongDetails {
  static parse(json: unknown): SongDetails | null {
    void json;
    return null;
  }

  static create(data: Omit<SongDetailsData, "v">): SongDetails {
    void data;
    return new SongDetails();
  }

  static fromLegacyColumns(row: {
    spotify_track_id: string;
    track_name: string;
    artist_name: string;
    album_name: string | null;
    album_art_url: string | null;
    spotify_url: string;
    preview_url: string | null;
  }): SongDetails | null {
    void row;
    return null;
  }

  get spotifyId(): string {
    return "";
  }
  get title(): string {
    return "";
  }
  get artists(): string[] {
    return [];
  }
  get artistLine(): string {
    return "";
  }
  get album(): string {
    return "";
  }
  get durationMs(): number | null {
    return null;
  }
  get isrc(): string | null {
    return null;
  }
  get cover(): { large: string; small: string } | null {
    return null;
  }
  get links(): SongDetailsData["links"] {
    return { spotify: "", appleMusic: null, deezer: null };
  }
  get previews(): SongPreviews {
    return { itunes: null, deezerId: null };
  }

  previewSources(): string[] {
    return [];
  }

  itunesPreviewUrl(): string | null {
    return null;
  }

  toJSON(): SongDetailsData {
    return {
      v: 1,
      spotifyId: "",
      title: "",
      artists: [],
      album: "",
      durationMs: null,
      isrc: null,
      cover: null,
      links: { spotify: "", appleMusic: null, deezer: null },
      previews: { itunes: null, deezerId: null },
    };
  }
}

// Stub for /feature music-service: replaced by the implementation.
export function previewSourcesForPick(row: { music: unknown; preview_url: string | null }): string[] {
  void row;
  return [];
}
