// The order comments are listed in (src/features/reactions/comment-order.ts):
// most liked first, then oldest first, kept while they're open.
import { describe, expect, it } from "vitest";
import { inOpenedOrder, mostLikedFirst, previewOrder } from "@/features/reactions/comment-order";

const comment = (id: string, postedAt: number, likes = 0, changes: { parentId?: string; authorId?: string } = {}) => ({
  id,
  postedAt,
  authorId: "someone",
  parentId: null as string | null,
  likes: { count: likes, you: false, byAuthor: false },
  ...changes,
});
const ids = (comments: { id: string }[]) => comments.map(({ id }) => id);

describe("most liked first", () => {
  it("puts the most liked first, then the oldest, and leaves replies out", () => {
    const given = [comment("old", 1), comment("new", 9), comment("one", 5, 1), comment("three", 7, 3), comment("reply", 2, 8, { parentId: "old" }), comment("also-one", 3, 1)];
    expect(mostLikedFirst(given)).toEqual(["three", "also-one", "one", "old", "new"]);
  });

  it("counts a comment whose likes aren't known as having none", () => {
    expect(mostLikedFirst([{ ...comment("unknown", 1), likes: undefined }, comment("liked", 2, 1)])).toEqual(["liked", "unknown"]);
  });
});

describe("while they're open", () => {
  const OPENED = ["b", "a"];

  it("nothing moves as likes change", () => {
    expect(ids(inOpenedOrder([comment("a", 1, 50), comment("b", 2)], OPENED, "you"))).toEqual(["b", "a"]);
  });

  it("your new comments go on top, newest first, and other people's at the end", () => {
    const mine = { authorId: "you" };
    const given = [comment("a", 1), comment("b", 2), comment("theirs", 3), comment("theirs-2", 4), comment("mine", 5, 0, mine), comment("mine-2", 6, 0, mine)];
    expect(ids(inOpenedOrder(given, OPENED, "you"))).toEqual(["mine-2", "mine", "b", "a", "theirs", "theirs-2"]);
  });

  it("a comment that comes back (its delete failed) goes back to its place, even your own", () => {
    expect(ids(inOpenedOrder([comment("b", 2)], OPENED, "you"))).toEqual(["b"]);
    expect(ids(inOpenedOrder([comment("a", 1, 0, { authorId: "you" }), comment("b", 2)], OPENED, "you"))).toEqual(["b", "a"]);
  });
});

describe("the Feed's preview", () => {
  it("is most liked first, then newest, with yours since they were opened on top, and no replies", () => {
    const mine = { authorId: "you" };
    const given = [comment("old", 1), comment("liked", 2, 3), comment("new", 8), comment("reply", 9, 9, { parentId: "old" }), comment("mine-before", 3, 0, mine), comment("mine-new", 5, 0, mine)];
    expect(ids(previewOrder(given, ["liked", "old", "mine-before"], "you"))).toEqual(["mine-new", "liked", "new", "mine-before", "old"]);
  });
});
