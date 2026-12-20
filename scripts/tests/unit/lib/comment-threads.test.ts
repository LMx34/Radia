// Threading comments into conversations (threadComments in
// src/lib/comment-threads.ts), shared by the Feed and the Midweek Mix:
// original comments oldest first, each with its replies (one level deep)
// oldest first, and a reply whose comment isn't in the list left out (the
// database hides a reply when you can't see the comment it answers).
import { describe, expect, it } from "vitest";
import { threadComments } from "@/lib/comment-threads";

type Item = { id: string; parentId: string | null; postedAt: number; body: string };

const item = (id: string, postedAt: number, parentId: string | null = null): Item => ({
  id,
  parentId,
  postedAt,
  body: `words of ${id}`,
});

// The threads as [comment id, [reply ids]], to compare at a glance.
const shape = (threads: { comment: Item; replies: Item[] }[]) =>
  threads.map((thread) => [thread.comment.id, thread.replies.map((reply) => reply.id)]);

describe("threadComments", () => {
  it("gives each comment with no replies its own thread, oldest first (and nothing for no comments)", () => {
    const threads = threadComments([item("b", 2), item("a", 1), item("c", 3)]);
    expect(shape(threads)).toEqual([
      ["a", []],
      ["b", []],
      ["c", []],
    ]);
    expect(threadComments<Item>([])).toEqual([]);
  });

  it("puts each reply under the comment it answers, not in a thread of its own", () => {
    const threads = threadComments([item("a", 1), item("b", 2), item("r1", 3, "a"), item("r2", 4, "b")]);
    expect(shape(threads)).toEqual([
      ["a", ["r1"]],
      ["b", ["r2"]],
    ]);
  });

  it("orders each comment's replies oldest first, whatever order they come in", () => {
    const threads = threadComments([item("r3", 30, "a"), item("a", 1), item("r1", 10, "a"), item("r2", 20, "a")]);
    expect(shape(threads)).toEqual([["a", ["r1", "r2", "r3"]]]);
  });

  it("orders the comments by when they were posted, not by when their latest reply was", () => {
    const threads = threadComments([item("a", 1), item("b", 2), item("late-reply-to-a", 99, "a")]);
    expect(shape(threads)).toEqual([
      ["a", ["late-reply-to-a"]],
      ["b", []],
    ]);
  });

  it("leaves out a reply whose comment isn't in the list", () => {
    const threads = threadComments([item("a", 1), item("orphan", 2, "not-here"), item("r1", 3, "a")]);
    expect(shape(threads)).toEqual([["a", ["r1"]]]);
  });

  it("gives back the same items it was given, with everything on them", () => {
    const original = item("a", 1);
    const reply = item("r1", 2, "a");
    const [thread] = threadComments([original, reply]);
    expect(thread?.comment).toBe(original);
    expect(thread?.replies[0]).toBe(reply);
  });
});
