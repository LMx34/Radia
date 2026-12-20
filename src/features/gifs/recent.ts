import { addRecentGif, gifColumns, RECENT_GIFS_LIMIT, type CommentGif } from "@/lib/gifs";

// The GIF picker's Recent tab: the GIFs you've posted from this device,
// newest first, kept in its storage (never on Radia's server).
const KEY = "radia:recent-gifs";

export function readRecentGifs(): CommentGif[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(saved)) return [];
    // Only GIFs Radia could post, in case the storage was changed by hand.
    return saved
      .filter((gif): gif is CommentGif => Boolean(gif && typeof gif === "object" && gifColumns(gif as CommentGif)))
      .slice(0, RECENT_GIFS_LIMIT);
  } catch {
    return [];
  }
}

export function rememberGif(gif: CommentGif): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(addRecentGif(readRecentGifs(), gif)));
  } catch {
    // Private browsing or full storage: Recent just won't have it.
  }
}
