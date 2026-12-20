// Stub for /feature gif-comments: replaced by the implementation.
// GIFs in comments (GIPHY). This file must import nothing.

export type CommentGif = { id: string; title: string | null; width: number; height: number };

// Stub for /feature gif-comments: replaced by the implementation.
export function isGifId(id: string): boolean {
  void id;
  return false;
}

// Stub for /feature gif-comments: replaced by the implementation.
export function gifUrls(id: string): { animated: string; still: string; large: string } {
  void id;
  return { animated: "", still: "", large: "" };
}

// Stub for /feature gif-comments: replaced by the implementation.
export function gifSize(width: number, height: number, maxWidth?: number): { width: number; height: number } {
  void width;
  void height;
  void maxWidth;
  return { width: 0, height: 0 };
}

// Stub for /feature gif-comments: replaced by the implementation.
export function addRecentGif(list: CommentGif[], gif: CommentGif): CommentGif[] {
  void list;
  void gif;
  return [];
}
