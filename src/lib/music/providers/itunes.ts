import { chooseMatch, splitArtists, stripExtras, type MatchQuery } from "@/lib/music/matching";
import { isValid } from "@/lib/music/schema";
import type { MusicSource } from "@/lib/music/service";

// Apple's iTunes Search API: free, no key, about 20 searches a minute. It
// gives a 30-second preview (Apple's addresses don't expire) and the song's
// Apple Music link.

const SEARCH_URL = "https://itunes.apple.com/search";
const TIMEOUT_MS = 6000;

// Apple's stores differ a little from country to country. Most songs are in
// the Australian one, and the US one fills the gaps. Previews from either
// play anywhere.
const STORES = ["AU", "US"];

type ItunesSong = {
  trackName?: string;
  artistName?: string;
  trackTimeMillis?: number;
  previewUrl?: string;
  trackViewUrl?: string;
};

type Found = { previewUrl: string | null; appleMusicUrl: string | null };

// The song's preview and Apple Music link, or null if neither store has it.
// Never throws: a song without a preview is fine. Makes at most one search
// per store, and stops at the first store with a match.
export async function findOnItunes(query: MatchQuery): Promise<Found | null> {
  const term = `${stripExtras(query.title)} ${splitArtists(query.artists)[0] ?? ""}`.trim();
  if (!term) return null;
  for (const country of STORES) {
    const found = await searchStore(term, country, query);
    if (found) return found;
  }
  return null;
}

async function searchStore(term: string, country: string, query: MatchQuery): Promise<Found | null> {
  const params = new URLSearchParams({ term, media: "music", entity: "song", limit: "15", country });
  let results: ItunesSong[];
  try {
    const response = await fetch(`${SEARCH_URL}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) return null;
    const body = (await response.json()) as { results?: ItunesSong[] };
    results = Array.isArray(body.results) ? body.results : [];
  } catch {
    return null;
  }

  const candidates = results.map((song) => ({
    title: song.trackName,
    artist: song.artistName,
    durationMs: typeof song.trackTimeMillis === "number" ? song.trackTimeMillis : null,
    previewUrl: isValid.itunesPreview(song.previewUrl) ? (song.previewUrl as string) : null,
    appleMusicUrl: isValid.appleMusicLink(song.trackViewUrl) ? (song.trackViewUrl as string) : null,
  }));
  // A matching version with a preview is preferred over one without.
  const match =
    chooseMatch(query, candidates.filter((candidate) => candidate.previewUrl)) ?? chooseMatch(query, candidates);
  return match ? { previewUrl: match.previewUrl, appleMusicUrl: match.appleMusicUrl } : null;
}

export const itunesSource: MusicSource = {
  name: "iTunes",
  async find(song) {
    const found = await findOnItunes({ title: song.title, artists: song.artists.join(", "), durationMs: song.durationMs });
    if (!found) return null;
    return { previews: { itunes: found.previewUrl }, links: { appleMusic: found.appleMusicUrl } };
  },
};
