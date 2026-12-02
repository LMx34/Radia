// Stub for /feature music-service: replaced by the implementation.
import type { SongDetails } from "@/lib/music/schema";

export type CatalogueSong = {
  id: string;
  title: string;
  artists: string[];
  album: string;
  durationMs: number | null;
  isrc: string | null;
  cover: { large: string; small: string } | null;
  spotifyUrl: string;
};

export type SongSummary = { id: string; title: string; artists: string; album: string; coverSmallUrl: string | null };

export interface Catalogue {
  search(query: string): Promise<CatalogueSong[]>;
  getSong(id: string): Promise<CatalogueSong | null>;
}

export type SourceResult = {
  previews?: { itunes?: string | null; deezerId?: string | null };
  links?: { appleMusic?: string | null; deezer?: string | null };
};

export interface MusicSource {
  name: string;
  find(song: CatalogueSong): Promise<SourceResult | null>;
}

// Stub for /feature music-service: replaced by the implementation.
export class MusicError extends Error {
  constructor(message = "") {
    super(message);
    this.name = "MusicError";
  }
}

// Stub for /feature music-service: replaced by the implementation.
export class MusicService {
  constructor(options: { catalogue: Catalogue; sources: MusicSource[] }) {
    void options;
  }

  async search(query: string): Promise<SongSummary[]> {
    void query;
    return [];
  }

  async getSong(id: string, options?: { previous?: SongDetails | null }): Promise<SongDetails | null> {
    void id;
    void options;
    return null;
  }
}

// Stub for /feature music-service: replaced by the implementation.
export const music: MusicService = new MusicService({
  catalogue: { search: async () => [], getSong: async () => null },
  sources: [],
});
