import { isGifId, type CommentGif } from "@/lib/gifs";

// Asking GIPHY for trending GIFs (an empty search) or a search, kept in the
// shared server cache: the free key has a small hourly limit for the whole
// app, and every opening of the picker asks for Trending. The default
// lifetime refreshes an answer at most every 15 minutes. Only the search is
// in the cache's key, never the GIPHY key, and a failure throws, so it isn't
// kept. Only for findGifs (actions.ts), which checks who's asking first.
const GIPHY_API = "https://api.giphy.com/v1/gifs";
const RESULTS = 24;
const MAX_TITLE = 200;

type GiphyGif = { id?: unknown; title?: unknown; images?: { fixed_width?: { width?: unknown; height?: unknown } } };

export async function giphyGifs(search: string): Promise<CommentGif[]> {
  "use cache: remote";
  const key = process.env.GIPHY_API_KEY;
  if (!key) throw new Error("GIPHY_API_KEY isn't set");

  const url = new URL(`${GIPHY_API}/${search ? "search" : "trending"}`);
  url.searchParams.set("api_key", key);
  if (search) url.searchParams.set("q", search);
  url.searchParams.set("limit", String(RESULTS));
  url.searchParams.set("rating", "pg-13");
  url.searchParams.set("bundle", "fixed_width");

  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) {
    console.error("GIPHY refused a GIF request:", response.status);
    throw new Error("GIPHY refused the request");
  }
  const json = (await response.json()) as { data?: GiphyGif[] };
  return (Array.isArray(json.data) ? json.data : []).flatMap(toCommentGif).slice(0, RESULTS);
}

function toCommentGif(gif: GiphyGif): CommentGif[] {
  const id = typeof gif.id === "string" ? gif.id : "";
  const width = Number(gif.images?.fixed_width?.width);
  const height = Number(gif.images?.fixed_width?.height);
  const sizeOk = (side: number) => Number.isInteger(side) && side >= 1 && side <= 4000;
  if (!isGifId(id) || !sizeOk(width) || !sizeOk(height)) return [];
  const title = typeof gif.title === "string" ? gif.title.trim() : "";
  return [{ id, title: title ? cutTitle(title) : null, width, height }];
}

function cutTitle(title: string): string {
  const characters = Array.from(title);
  if (characters.length <= MAX_TITLE) return title;
  return `${characters.slice(0, MAX_TITLE - 1).join("").trimEnd()}…`;
}
