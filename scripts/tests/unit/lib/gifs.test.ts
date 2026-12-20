// GIFs in comments: the helpers in src/lib/gifs.ts (which imports nothing).
// - isGifId: a plain GIPHY ID only (letters and digits, 1 to 64 of them), so
//   nobody can make Radia show a picture from another address;
// - gifUrls: GIPHY's addresses for the playing GIF (200w.gif), its still
//   frame (200w_s.gif) and the big one (giphy.gif);
// - gifSize: scaled down (never up) to at most 200px wide (or the width
//   given), keeping its shape, in whole pixels, each at least 1;
// - addRecentGif: the Recent list, newest first, no duplicates, at most 24.
import { describe, expect, it } from "vitest";
import { addRecentGif, gifSize, gifUrls, isGifId, type CommentGif } from "@/lib/gifs";

const GOOD = "3o7TKtnuHOHHUjR38Y";

describe("isGifId", () => {
  it("accepts plain GIPHY IDs: letters and digits, from 1 to 64 of them", () => {
    expect(isGifId(GOOD)).toBe(true);
    expect(isGifId("a")).toBe(true);
    expect(isGifId("0123456789")).toBe(true);
    expect(isGifId("A".repeat(64))).toBe(true);
  });

  it("refuses an empty ID and one over 64 characters", () => {
    expect(isGifId("A".repeat(64))).toBe(true);
    expect(isGifId("")).toBe(false);
    expect(isGifId("A".repeat(65))).toBe(false);
  });

  it("refuses anything that could point somewhere else: addresses, paths, punctuation and spaces", () => {
    expect(isGifId(GOOD)).toBe(true);
    for (const bad of [
      "https://evil.example/cat.gif",
      "//evil.example/cat",
      "../../secret",
      "abc/def",
      "abc-def",
      "abc_def",
      "abc.gif",
      "abc def",
      " abc",
      "abc\n",
      "abc?x=1",
      "ábc",
    ]) {
      expect(isGifId(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe("gifUrls", () => {
  it("gives GIPHY's playing, still and big addresses for the ID", () => {
    expect(gifUrls(GOOD)).toEqual({
      animated: `https://media.giphy.com/media/${GOOD}/200w.gif`,
      still: `https://media.giphy.com/media/${GOOD}/200w_s.gif`,
      large: `https://media.giphy.com/media/${GOOD}/giphy.gif`,
    });
  });
});

describe("gifSize", () => {
  it("scales a wide GIF down to 200px wide, keeping its shape, rounded to whole pixels", () => {
    expect(gifSize(480, 270)).toEqual({ width: 200, height: 113 });
    expect(gifSize(400, 300)).toEqual({ width: 200, height: 150 });
  });

  it("keeps a tall GIF's shape, limiting only its width", () => {
    expect(gifSize(300, 600)).toEqual({ width: 200, height: 400 });
  });

  it("never scales a small GIF up", () => {
    expect(gifSize(120, 90)).toEqual({ width: 120, height: 90 });
    expect(gifSize(200, 100)).toEqual({ width: 200, height: 100 });
  });

  it("uses the width given instead of 200", () => {
    expect(gifSize(600, 400, 300)).toEqual({ width: 300, height: 200 });
    expect(gifSize(100, 50, 300)).toEqual({ width: 100, height: 50 });
  });

  it("never gives a side of less than 1 pixel", () => {
    expect(gifSize(4000, 1)).toEqual({ width: 200, height: 1 });
  });
});

describe("addRecentGif", () => {
  const gif = (id: string, title: string | null = `${id} GIF`): CommentGif => ({ id, title, width: 200, height: 150 });

  it("puts a new GIF first", () => {
    expect(addRecentGif([gif("b1"), gif("c1")], gif("a1"))).toEqual([gif("a1"), gif("b1"), gif("c1")]);
    expect(addRecentGif([], gif("a1"))).toEqual([gif("a1")]);
  });

  it("moves a GIF already in the list to the front, without a duplicate", () => {
    expect(addRecentGif([gif("a1"), gif("b1"), gif("c1")], gif("c1"))).toEqual([gif("c1"), gif("a1"), gif("b1")]);
  });

  it("matches by ID, keeping the newest copy's details", () => {
    const renamed = { ...gif("b1"), title: "New title" };
    expect(addRecentGif([gif("a1"), gif("b1")], renamed)).toEqual([renamed, gif("a1")]);
  });

  it("keeps at most 24, dropping the oldest", () => {
    const full = Array.from({ length: 24 }, (_, index) => gif(`g${index}`));
    const result = addRecentGif(full, gif("fresh"));
    expect(result).toHaveLength(24);
    expect(result[0]).toEqual(gif("fresh"));
    expect(result.map((item) => item.id)).toEqual(["fresh", ...full.slice(0, 23).map((item) => item.id)]);
  });
});
