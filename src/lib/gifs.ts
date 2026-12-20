// GIFs in comments (GIPHY, Lewis, 21 December 2026). Radia keeps only which
// GIF it was (its GIPHY ID, title and size), never a copy, and builds the
// addresses from the ID. This file must import nothing: test scripts load it
// directly.

export type CommentGif = { id: string; title: string | null; width: number; height: number };

// A plain GIPHY ID: letters and digits only. Anything else is refused, so
// nobody can make Radia show a picture from another address. The database
// checks the same pattern.
const GIF_ID = /^[A-Za-z0-9]{1,64}$/;

export function isGifId(id: string): boolean {
  return GIF_ID.test(id);
}

// The playing GIF (200px wide), its still frame (for "reduce motion") and the
// full-size one (for the bigger view).
export function gifUrls(id: string): { animated: string; still: string; large: string } {
  const base = `https://media.giphy.com/media/${id}`;
  return { animated: `${base}/200w.gif`, still: `${base}/200w_s.gif`, large: `${base}/giphy.gif` };
}

// The size to show a GIF at: scaled down (never up) to at most `maxWidth`
// wide, keeping its shape, in whole pixels, each side at least 1.
export function gifSize(width: number, height: number, maxWidth = 200): { width: number; height: number } {
  const scale = width > maxWidth ? maxWidth / width : 1;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

// A GIF sent with a comment, checked as the database checks it: a plain
// GIPHY ID and whole-number sides from 1 to 4000. Gives the columns to save
// (the title cut to 200 characters), or null if it isn't valid.
export const MAX_GIF_TITLE = 200;

export function gifColumns(
  gif: CommentGif,
): { gif_id: string; gif_title: string | null; gif_width: number; gif_height: number } | null {
  const side = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 4000;
  if (!gif || typeof gif.id !== "string" || !isGifId(gif.id) || !side(gif.width) || !side(gif.height)) return null;
  const title = typeof gif.title === "string" ? Array.from(gif.title.trim()).slice(0, MAX_GIF_TITLE).join("") : "";
  return { gif_id: gif.id, gif_title: title || null, gif_width: gif.width, gif_height: gif.height };
}

export const RECENT_GIFS_LIMIT = 24;

// The Recent tab's list: the GIF just sent first, any earlier copy removed,
// at most 24.
export function addRecentGif(list: CommentGif[], gif: CommentGif): CommentGif[] {
  return [gif, ...list.filter((item) => item.id !== gif.id)].slice(0, RECENT_GIFS_LIMIT);
}

// What the comment boxes say when there's nothing to post, or the GIF chosen
// isn't one Radia can show.
export const NOTHING_TO_POST = "Write something or choose a GIF.";
export const GIF_NOT_VALID = "That GIF can’t be used. Please choose another.";

// A saved comment's GIF, from its columns (null if it has none, or its
// saved details aren't ones Radia can show).
export function gifFromColumns(row: {
  gif_id?: string | null;
  gif_title?: string | null;
  gif_width?: number | null;
  gif_height?: number | null;
}): CommentGif | null {
  if (!row.gif_id || !row.gif_width || !row.gif_height) return null;
  const gif = { id: row.gif_id, title: row.gif_title ?? null, width: row.gif_width, height: row.gif_height };
  return gifColumns(gif) ? gif : null;
}
