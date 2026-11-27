// 30-second song previews. Spotify no longer gives these out, so we find the
// same song on Apple's iTunes Search API (free, no key, about 20 searches a
// minute) and use Apple's preview.
//
// A match needs the same title (ignoring extras like "(Remastered 2011)" or
// "feat. …"), at least one artist in common (so covers and karaoke versions
// are skipped), and ideally the same length (so live, extended and remixed
// versions lose out). If nothing fits, there's no preview, rather than a
// wrong one.
//
// This file has no app-only imports, so the scripts can use it too.

export type PreviewQuery = {
  trackName: string; // as Spotify names it, e.g. "Wonderwall - Remastered"
  artistName: string; // Spotify's artists joined with ", "
  durationMs?: number | null; // the song's length on Spotify, if known
};

// The parts of an iTunes search result that matter here.
export type ItunesSong = {
  trackName?: string;
  artistName?: string;
  trackTimeMillis?: number;
  previewUrl?: string;
};

const SEARCH_URL = "https://itunes.apple.com/search";
const PREVIEW_URL = /^https:\/\/audio-ssl\.itunes\.apple\.com\//;

// Apple's stores differ a little from country to country. Most songs are in
// the Australian one, and the US one fills the gaps. Previews from either
// play anywhere.
const STORES = ["AU", "US"];

// Looks the song up on iTunes and returns the best preview's address, or null.
// Never throws: a pick without a preview is fine. Makes at most one search
// per store.
export async function findPreviewUrl(query: PreviewQuery): Promise<string | null> {
  const term = `${stripExtras(query.trackName)} ${splitArtists(query.artistName)[0] ?? ""}`.trim();
  if (!term) return null;
  for (const country of STORES) {
    const found = await searchStore(term, country, query);
    if (found) return found;
  }
  return null;
}

async function searchStore(term: string, country: string, query: PreviewQuery): Promise<string | null> {
  const params = new URLSearchParams({ term, media: "music", entity: "song", limit: "15", country });
  try {
    const response = await fetch(`${SEARCH_URL}?${params}`, { signal: AbortSignal.timeout(6000) });
    if (!response.ok) return null;
    const body = (await response.json()) as { results?: ItunesSong[] };
    return choosePreview(query, body.results ?? []);
  } catch {
    return null;
  }
}

// Picks the best matching song from iTunes results, and returns its preview.
export function choosePreview(query: PreviewQuery, results: ItunesSong[]): string | null {
  const title = simplify(stripExtras(query.trackName));
  const artists = new Set(splitArtists(query.artistName).map(simplifyArtist));
  let best: { url: string; score: number; gap: number } | null = null;

  for (const song of results) {
    if (!song.previewUrl || !PREVIEW_URL.test(song.previewUrl) || song.previewUrl.length > 1000) continue;
    if (!song.trackName || !song.artistName) continue;

    // At least one artist in common.
    if (!splitArtists(song.artistName).map(simplifyArtist).some((name) => artists.has(name))) continue;

    // The same title (best), or one inside the other (e.g. a subtitle).
    const songTitle = simplify(stripExtras(song.trackName));
    const shorter = Math.min(songTitle.length, title.length);
    const titleScore =
      songTitle === title ? 4 : shorter >= 4 && (songTitle.includes(title) || title.includes(songTitle)) ? 1 : 0;
    if (titleScore === 0) continue;

    // The same length, give or take a few seconds. Over a minute out, it's a
    // different version (an extended mix, say) or a different song.
    const gap =
      query.durationMs && song.trackTimeMillis ? Math.abs(query.durationMs - song.trackTimeMillis) : Infinity;
    if (gap !== Infinity && gap > 60000) continue;
    const lengthScore = gap === Infinity ? 0 : gap <= 2000 ? 3 : gap <= 5000 ? 2 : gap <= 15000 ? 1 : gap <= 30000 ? 0 : -2;

    const score = titleScore + lengthScore;
    if (score < 1) continue;
    if (!best || score > best.score || (score === best.score && gap < best.gap)) {
      best = { url: song.previewUrl, score, gap };
    }
  }
  return best?.url ?? null;
}

// The title without extras that differ between services: "(Remastered)",
// "[Live]", " - Radio Edit", "feat. Someone".
export function stripExtras(title: string): string {
  return title
    .replace(/\s*[([][^)\]]*[)\]]/g, " ")
    .replace(/\s+-\s+.*$/, " ")
    .replace(/\s+(?:feat|ft|featuring)\b\.?\s+.*$/i, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Artists listed together, e.g. "Calvin Harris, Dua Lipa" or
// "Simon & Garfunkel", split into single names.
export function splitArtists(artists: string): string[] {
  return artists
    .split(/\s*(?:,|&|\band\b|\bx\b|\bfeat\b\.?|\bft\b\.?|\bfeaturing\b|\bwith\b)\s*/i)
    .map((name) => name.trim())
    .filter(Boolean);
}

// For comparing: lower case, no accents or punctuation, "&" read as "and".
function simplify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function simplifyArtist(name: string): string {
  return simplify(name).replace(/^the /, "");
}
