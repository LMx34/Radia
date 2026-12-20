"use server";

import { getCurrentUser } from "@/features/auth/current-user";
import { isGifId, type CommentGif } from "@/lib/gifs";

// The GIF picker's search (Lewis, 21 December 2026). It runs on Radia's
// server so the GIPHY key (GIPHY_API_KEY) never reaches the browser, and only
// for people who are logged in, as the free key has an hourly limit for the
// whole app. An empty search gives GIPHY's trending GIFs.
const GIPHY_API = "https://api.giphy.com/v1/gifs";
const RESULTS = 24;
const MAX_QUERY = 50;
const MAX_TITLE = 200;
const NOT_LOADING = "GIFs aren't loading right now. Try again in a bit.";

type GiphyGif = { id?: unknown; title?: unknown; images?: { fixed_width?: { width?: unknown; height?: unknown } } };

export async function findGifs(query: string): Promise<{ gifs: CommentGif[] } | { error: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: NOT_LOADING };
  const key = process.env.GIPHY_API_KEY;
  if (!key) {
    console.warn("GIPHY_API_KEY isn't set, so the GIF picker can't load anything.");
    return { error: NOT_LOADING };
  }

  const search = String(query ?? "").trim().slice(0, MAX_QUERY);
  const url = new URL(`${GIPHY_API}/${search ? "search" : "trending"}`);
  url.searchParams.set("api_key", key);
  if (search) url.searchParams.set("q", search);
  url.searchParams.set("limit", String(RESULTS));
  url.searchParams.set("rating", "pg-13");
  url.searchParams.set("bundle", "fixed_width");

  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!response.ok) {
      console.error("GIPHY refused a GIF request:", response.status);
      return { error: NOT_LOADING };
    }
    const json = (await response.json()) as { data?: GiphyGif[] };
    const gifs = (Array.isArray(json.data) ? json.data : []).flatMap(toCommentGif).slice(0, RESULTS);
    return { gifs };
  } catch (error) {
    // Only the kind of failure: the error's message could include the
    // address, and with it the key.
    console.error("Asking GIPHY for GIFs failed:", error instanceof Error ? error.name : "unknown error");
    return { error: NOT_LOADING };
  }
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
