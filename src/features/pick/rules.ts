// Limits for picks, shared by the browser and the server.

import { characterCount } from "@/lib/text-length";

// Longest caption allowed. The database refuses anything longer too, so
// changing this also needs a database change.
export const MAX_CAPTION_LENGTH = 150;

// Searching starts once this many letters have been typed.
export const MIN_SEARCH_LENGTH = 2;

// Longest comment allowed. The database refuses anything longer too.
export const MAX_COMMENT_LENGTH = 500;

// A caption as it's saved: runs of spaces and line breaks become one space,
// with none at either end.
export function cleanCaption(typed: string): string {
  return typed.replace(/\s+/g, " ").trim();
}

// How long a caption is, the way the database counts (so an emoji is one,
// not two). Counts the caption as it will be saved.
export function captionLength(typed: string): number {
  return characterCount(cleanCaption(typed));
}
