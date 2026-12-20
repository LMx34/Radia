"use server";

import type { CommentGif } from "@/lib/gifs";

// Stub for /feature gif-comments: replaced by the implementation.
export async function findGifs(query: string): Promise<{ gifs: CommentGif[] } | { error: string }> {
  void query;
  return { gifs: [] };
}
