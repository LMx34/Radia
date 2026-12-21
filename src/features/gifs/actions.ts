"use server";

import { getCurrentUser } from "@/features/auth/current-user";
import type { CommentGif } from "@/lib/gifs";
import { giphyGifs } from "./giphy";

// The GIF picker's search (Lewis, 21 December 2026). It runs on Radia's
// server so the GIPHY key (GIPHY_API_KEY) never reaches the browser, and only
// for people who are logged in, as the free key has an hourly limit for the
// whole app (answers are cached too: giphy.ts). An empty search gives
// GIPHY's trending GIFs.
const MAX_QUERY = 50;
const NOT_LOADING = "GIFs aren't loading right now. Try again in a bit.";

export async function findGifs(query: string): Promise<{ gifs: CommentGif[] } | { error: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: NOT_LOADING };
  if (!process.env.GIPHY_API_KEY) {
    console.warn("GIPHY_API_KEY isn't set, so the GIF picker can't load anything.");
    return { error: NOT_LOADING };
  }

  const search = String(query ?? "").trim().slice(0, MAX_QUERY);
  try {
    return { gifs: await giphyGifs(search) };
  } catch (error) {
    // Only the kind of failure: the error's message could include the
    // address, and with it the key.
    console.error("Asking GIPHY for GIFs failed:", error instanceof Error ? error.name : "unknown error");
    return { error: NOT_LOADING };
  }
}
