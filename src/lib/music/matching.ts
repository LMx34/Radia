// Matching a Spotify song to the same song on another service (iTunes,
// Deezer), whose titles and artist names are written a little differently.
//
// A match needs the same title (ignoring extras like "(Remastered 2011)" or
// "feat. …"), at least one artist in common (so covers and karaoke versions
// are skipped), and ideally the same length (so live, extended and remixed
// versions lose out). If nothing fits, there's no match, rather than a wrong
// one.
//
// This file has no imports, so the scripts can load it directly in Node.

export type MatchQuery = {
  title: string; // as Spotify names it, e.g. "Wonderwall - Remastered"
  artists: string; // Spotify's artists joined with ", "
  durationMs?: number | null; // the song's length on Spotify, if known
};

// What's needed of another service's song. Anything else on it is kept, and
// the chosen candidate is given back as it was.
export type MatchCandidate = { title?: string; artist?: string; durationMs?: number | null };

// The best matching candidate, or null if none fits.
export function chooseMatch<T extends MatchCandidate>(query: MatchQuery, candidates: T[]): T | null {
  const title = simplify(stripExtras(query.title));
  const artists = new Set(splitArtists(query.artists).map(simplifyArtist));
  let best: { candidate: T; score: number; gap: number } | null = null;

  for (const candidate of candidates) {
    if (!candidate.title || !candidate.artist) continue;

    // At least one artist in common.
    if (!splitArtists(candidate.artist).map(simplifyArtist).some((name) => artists.has(name))) continue;

    // The same title (best), or one inside the other (e.g. a subtitle).
    const candidateTitle = simplify(stripExtras(candidate.title));
    const shorter = Math.min(candidateTitle.length, title.length);
    const titleScore =
      candidateTitle === title
        ? 4
        : shorter >= 4 && (candidateTitle.includes(title) || title.includes(candidateTitle))
          ? 1
          : 0;
    if (titleScore === 0) continue;

    // The same length, give or take a few seconds. Over a minute out, it's a
    // different version (an extended mix, say) or a different song.
    const gap =
      query.durationMs && candidate.durationMs ? Math.abs(query.durationMs - candidate.durationMs) : Infinity;
    if (gap !== Infinity && gap > 60000) continue;
    const lengthScore =
      gap === Infinity ? 0 : gap <= 2000 ? 3 : gap <= 5000 ? 2 : gap <= 15000 ? 1 : gap <= 30000 ? 0 : -2;

    const score = titleScore + lengthScore;
    if (score < 1) continue;
    if (!best || score > best.score || (score === best.score && gap < best.gap)) {
      best = { candidate, score, gap };
    }
  }
  return best?.candidate ?? null;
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
