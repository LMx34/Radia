// Loading the likes on comments (src/features/reactions/load-comment-likes.ts).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadCommentLikes } from "@/features/reactions/load-comment-likes";
import type { Db } from "@/lib/db";

const rpc = vi.fn();
const db = { rpc } as unknown as Db;
const row = (comment_id: string, likes: number) => ({ comment_id, likes, liked_by_you: true, liked_by_author: false });

beforeEach(() => void rpc.mockReset());

describe("the likes on comments", () => {
  it("come by comment ID, from the function for that kind of comment", async () => {
    rpc.mockResolvedValue({ data: [row("a", 3)], error: null });
    expect(await loadCommentLikes(db, "mix_comment_like_counts", ["a", "b"])).toEqual(new Map([["a", { count: 3, you: true, byAuthor: false }]]));
    expect(rpc.mock.calls).toEqual([["mix_comment_like_counts", { comment_ids: ["a", "b"] }]]);
  });

  it("are asked for 200 at a time, and not at all with no comments", async () => {
    rpc.mockImplementation(async (_name, { comment_ids }) => ({ data: [row(comment_ids[0], 1)], error: null }));
    const ids = Array.from({ length: 201 }, (_, index) => `c-${index}`);
    expect([...(await loadCommentLikes(db, "comment_like_counts", ids)).keys()]).toEqual(["c-0", "c-200"]);
    expect(rpc.mock.calls.map(([, { comment_ids }]) => comment_ids.length)).toEqual([200, 1]);
    rpc.mockClear();
    expect((await loadCommentLikes(db, "comment_like_counts", [])).size).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("are none, with a note in the log, when they can't be loaded", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "down" } });
    expect((await loadCommentLikes(db, "comment_like_counts", ["a"])).size).toBe(0);
    expect(logged).toHaveBeenCalled();
  });
});
