// GIF comments on a post (postComment(pickId, text, replyTo?, gif?) in
// src/features/posts/actions.ts):
// - a GIF on its own, or with words, is saved with the GIF's ID, title,
//   width and height; a GIF-only comment's words are empty, never "GIF";
// - with neither words (spaces don't count) nor a GIF: "Write something or
//   choose a GIF.", saving nothing;
// - words keep their 500-character limit with a GIF;
// - a GIF that isn't a plain GIPHY ID, or whose size is out of range, isn't
//   saved;
// - replies with a GIF are filed like any reply;
// - the same people are told as for any comment, with "GIF" as the text when
//   there are no words ("Sam commented on your song: GIF", "Sam replied to
//   your comment: GIF"), and the words as usual otherwise.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendNotifications } from "@/features/notifications/server";
import { postComment } from "@/features/posts/actions";
import type { CommentGif } from "@/lib/gifs";
import { nextState, runAfter } from "../support/next";
import { testUser } from "../support/user";
import { createReplyDb, type ReplyDb } from "./reply-db";

vi.mock("@/features/notifications/server", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/features/notifications/server")>();
  return { ...original, sendNotifications: vi.fn(async () => 1) };
});
const sent = vi.mocked(sendNotifications);

const dbs = vi.hoisted(() => ({ yours: undefined as unknown, server: undefined as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => (dbs.yours as ReplyDb).client }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => (dbs.server as ReplyDb).client }));
const yours = () => dbs.yours as ReplyDb;

const PICK = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const OWNER = "33333333-3333-4333-8333-333333333333"; // whose pick it is
const SAM = "56565656-5656-4565-8565-565656565656";
const SAMS_COMMENT = "12121212-1212-4121-8121-121212121212";
const NEW_COMMENT = "45454545-4545-4545-8545-454545454545";

const GIF: CommentGif = { id: "3o7TKtnuHOHHUjR38Y", title: "Dance Party GIF", width: 480, height: 270 };
const UNTITLED: CommentGif = { id: "xT9IgG50Fb7Mi0prBC", title: null, width: 200, height: 200 };
const gifColumns = (gif: CommentGif) => ({
  gif_id: gif.id,
  gif_title: gif.title,
  gif_width: gif.width,
  gif_height: gif.height,
});

beforeEach(() => {
  dbs.yours = createReplyDb();
  dbs.server = createReplyDb();
  (dbs.server as ReplyDb).gives("can_see_posts_of", true);
  yours().holds("picks", [{ id: PICK, user_id: OWNER, reveal_at: "2026-12-20T03:00:00+00:00" }]);
  yours().holds("comments", [
    { id: SAMS_COMMENT, pick_id: PICK, user_id: SAM, parent_id: null, body: "Some words", created_at: "2026-12-20T04:00:00+00:00" },
  ]);
  yours().givesIds("comments", NEW_COMMENT);
  sent.mockReset();
  sent.mockResolvedValue(1);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const sends = () => sent.mock.calls.map(([to, kind, message]) => ({ to, kind, message }));
const commentMessage = (start: string) => ({
  title: "Radia",
  body: `${testUser.displayName} commented on your song: ${start}`,
  url: `/posts/${PICK}`,
  tag: `comment-${NEW_COMMENT}`,
});
const replyMessage = (start: string) => ({
  title: "Radia",
  body: `${testUser.displayName} replied to your comment: ${start}`,
  url: `/posts/${PICK}`,
  tag: `reply-${NEW_COMMENT}`,
});

describe("saving a GIF comment", () => {
  it("saves a GIF on its own, with empty words (never \"GIF\"), as you, and refreshes the page", async () => {
    expect(await postComment(PICK, "", undefined, GIF)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "", ...gifColumns(GIF) },
    ]);
    expect(nextState.refreshes).toBe(1);
  });

  it("counts words that are only spaces as no words, beside a GIF", async () => {
    expect(await postComment(PICK, "  \n\t ", undefined, GIF)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "", ...gifColumns(GIF) },
    ]);
  });

  it("saves a GIF with words, tidied as usual", async () => {
    expect(await postComment(PICK, "  This song\n\n\n\nslaps  ", undefined, GIF)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "This song\n\nslaps", ...gifColumns(GIF) },
    ]);
  });

  it("saves a GIF with no title, its title empty", async () => {
    expect(await postComment(PICK, "", undefined, UNTITLED)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "", gif_id: UNTITLED.id, gif_title: null, gif_width: 200, gif_height: 200 },
    ]);
  });

  it("refuses a comment with neither words nor a GIF, saving and sending nothing", async () => {
    expect(await postComment(PICK, "")).toEqual({ error: "Write something or choose a GIF." });
    expect(await postComment(PICK, "  \n\t ")).toEqual({ error: "Write something or choose a GIF." });
    expect(await postComment(PICK, " ", undefined, undefined)).toEqual({ error: "Write something or choose a GIF." });
    expect(yours().insertsInto("comments")).toEqual([]);
    expect(nextState.refreshes).toBe(0);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
  });

  it("keeps the 500-character limit for words with a GIF", async () => {
    expect(await postComment(PICK, "a".repeat(501), undefined, GIF)).toEqual({
      error: "Please keep comments to 500 characters or fewer.",
    });
    expect(yours().insertsInto("comments")).toEqual([]);
    expect(await postComment(PICK, "a".repeat(500), undefined, GIF)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "a".repeat(500), ...gifColumns(GIF) },
    ]);
  });

  it("doesn't save a GIF whose ID isn't a plain GIPHY ID", async () => {
    for (const id of ["https://evil.example/cat.gif", "../x", "abc-def", "", "a".repeat(65)]) {
      const result = await postComment(PICK, "Look at this", undefined, { ...GIF, id });
      expect(result, JSON.stringify(id)).toEqual({ error: expect.any(String) });
    }
    expect(yours().insertsInto("comments")).toEqual([]);
    expect(nextState.refreshes).toBe(0);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
    // A good one still goes through.
    expect(await postComment(PICK, "Look at this", undefined, GIF)).toEqual({});
  });

  it("doesn't save a GIF whose width or height isn't a whole number from 1 to 4000", async () => {
    for (const size of [
      { width: 0, height: 100 },
      { width: 100, height: 0 },
      { width: 4001, height: 100 },
      { width: 100, height: 4001 },
      { width: 100.5, height: 100 },
      { width: -5, height: 100 },
    ]) {
      const result = await postComment(PICK, "", undefined, { ...GIF, ...size });
      expect(result, JSON.stringify(size)).toEqual({ error: expect.any(String) });
    }
    expect(yours().insertsInto("comments")).toEqual([]);
    expect(await postComment(PICK, "", undefined, { ...GIF, width: 4000, height: 1 })).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "", ...gifColumns({ ...GIF, width: 4000, height: 1 }) },
    ]);
  });

  it("files a GIF reply under the comment, like any reply", async () => {
    expect(await postComment(PICK, "", SAMS_COMMENT, GIF)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "", parent_id: SAMS_COMMENT, ...gifColumns(GIF) },
    ]);
  });

  it("says comments open once the pick is revealed when the rules refuse a GIF comment", async () => {
    yours().failInserts("comments", { code: "42501", message: "row-level security" });
    expect(await postComment(PICK, "", undefined, GIF)).toEqual({ error: "Comments open once this pick is revealed." });
    expect(nextState.refreshes).toBe(0);
  });
});

describe("who is told about a GIF comment", () => {
  it("tells the post's owner \"… commented on your song: GIF\" for a GIF on its own", async () => {
    await postComment(PICK, "", undefined, GIF);
    await runAfter();
    expect(sends()).toEqual([{ to: [OWNER], kind: "comment", message: commentMessage("GIF") }]);
  });

  it("uses the words as usual when the GIF has words", async () => {
    expect(await postComment(PICK, "Obsessed with this", undefined, GIF)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "Obsessed with this", ...gifColumns(GIF) },
    ]);
    await runAfter();
    expect(sends()).toEqual([{ to: [OWNER], kind: "comment", message: commentMessage("Obsessed with this") }]);
  });

  it("tells the person replied to \"… replied to your comment: GIF\", and the owner \"… commented on your song: GIF\", for a GIF-only reply", async () => {
    await postComment(PICK, "", SAMS_COMMENT, GIF);
    await runAfter();
    expect(sends()).toHaveLength(2);
    expect(sends()).toEqual(
      expect.arrayContaining([
        { to: [SAM], kind: "comment", message: replyMessage("GIF") },
        { to: [OWNER], kind: "comment", message: commentMessage("GIF") },
      ]),
    );
  });

  it("tells nobody about a GIF on your own post", async () => {
    yours().holds("picks", [{ id: PICK, user_id: testUser.id, reveal_at: "2026-12-20T03:00:00+00:00" }]);
    expect(await postComment(PICK, "", undefined, GIF)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "", ...gifColumns(GIF) },
    ]);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
  });
});
