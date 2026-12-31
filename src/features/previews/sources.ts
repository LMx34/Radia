// The addresses a preview can be played from. (A saved pick's come from
// previewSourcesForPick, in src/lib/music/schema.ts.)

// Which service a preview address belongs to, for its timing.
export function previewProvider(source: string): string {
  return source.startsWith("/api/previews/deezer/") || source.endsWith("?from=deezer") ? "deezer" : "itunes";
}

// The addresses to try for a search result's preview, before it's picked
// (/api/previews/song/[id] looks its previews up): Apple's, then Deezer's,
// as previewSourcesForPick gives for a saved pick.
export function songPreviewSources(spotifyId: string): string[] {
  const base = `/api/previews/song/${encodeURIComponent(spotifyId)}`;
  return [`${base}?from=itunes`, `${base}?from=deezer`];
}
