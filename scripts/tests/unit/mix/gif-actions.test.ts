// GIF comments on a Midweek Mix answer (postMixComment(answerId, text,
// replyTo?, gif?) in src/features/mix/view-actions.ts), the same way as on
// posts:
// - a GIF on its own, or with words, is saved with the GIF's ID, title,
//   width and height; a GIF-only comment's words are empty, never "GIF";
// - with neither words (spaces don't count) nor a GIF: "Write something or
//   choose a GIF.", saving nothing;
// - words keep their 500-character limit with a GIF;
// - a GIF that isn't a plain GIPHY ID, or whose size is out of range, isn't
//   saved;
// - an original comment still tells nobody; a GIF-only reply tells the
//   person replied to "… replied to your comment: GIF".
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendNotifications } from "@/features/notifications/server";
import { postMixComment } from "@/features/mix/view-actions";
import type { CommentGif } from "@/lib/gifs";
import { nextState, runAfter } from "../support/next";
import { testUser } from "../support/user";
import { createReplyDb, type ReplyDb } from "../posts/reply-db";

vi.mock("@/features/notifications/server", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/features/notifications/server")>();
  return { ...original, sendNotifications: vi.fn(async () => 1) };
});
const sent = vi.mocked(sendNotifications);

const dbs = vi.hoisted(() => ({ yours: undefined as unknown, server: undefined as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => (dbs.yours as ReplyDb).client }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => (dbs.server as ReplyDb).client }));
const yours = () => dbs.yours as ReplyDb;

const ANSWER = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const PROMPT = "5b0c6a3e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const OWNER = "33333333-3333-4333-8333-333333333333"; // whose answer it is
const SAM = "56565656-5656-4565-8565-565656565656";
const SAMS_COMMENT = "12121212-1212-4121-8121-121212121212";
const NEW_REPLY = "45454545-4545-4545-8545-454545454545";

const GIF: CommentGif = { id: "3o7TKtnuHOHHUjR38Y", title: "Dance Party GIF", width: 480, height: 270 };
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
  yours().holds("mix_answers", [{ id: ANSWER, prompt_id: PROMPT, user_id: OWNER }]);
  yours().holds("mix_comments", [
    { id: SAMS_COMMENT, answer_id: ANSWER, user_id: SAM, parent_id: null, body: "Some words", created_at: "2026-12-16T03:00:00+00:00" },
  ]);
  yours().givesIds("mix_comments", NEW_REPLY);
  sent.mockReset();
  sent.mockResolvedValue(1);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const sends = () => sent.mock.calls.map(([to, kind, message]) => ({ to, kind, message }));

describe("saving a GIF comment on an answer", () => {
  it("saves a GIF on its own, with empty words (never \"GIF\"), as you, and refreshes", async () => {
    expect(await postMixComment(ANSWER, "", undefined, GIF)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([
      { answer_id: ANSWER, user_id: testUser.id, body: "", ...gifColumns(GIF) },
    ]);
    expect(nextState.refreshes).toBe(1);
  });

  it("counts words that are only spaces as no words, beside a GIF", async () => {
    expect(await postMixComment(ANSWER, " \n ", undefined, GIF)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([
      { answer_id: ANSWER, user_id: testUser.id, body: "", ...gifColumns(GIF) },
    ]);
  });

  it("saves a GIF with words, tidied as usual", async () => {
    expect(await postMixComment(ANSWER, "  so\n\n\n\ngood  ", undefined, GIF)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([
      { answer_id: ANSWER, user_id: testUser.id, body: "so\n\ngood", ...gifColumns(GIF) },
    ]);
  });

  it("saves a GIF with no title, its title empty", async () => {
    const untitled = { ...GIF, title: null };
    expect(await postMixComment(ANSWER, "", undefined, untitled)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([
      { answer_id: ANSWER, user_id: testUser.id, body: "", ...gifColumns(untitled) },
    ]);
  });

  it("refuses a comment or reply with neither words nor a GIF, saving and sending nothing", async () => {
    expect(await postMixComment(ANSWER, "")).toEqual({ error: "Write something or choose a GIF." });
    expect(await postMixComment(ANSWER, "  \n\t ")).toEqual({ error: "Write something or choose a GIF." });
    expect(await postMixComment(ANSWER, " ", SAMS_COMMENT)).toEqual({ error: "Write something or choose a GIF." });
    expect(yours().insertsInto("mix_comments")).toEqual([]);
    expect(nextState.refreshes).toBe(0);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
  });

  it("keeps the 500-character limit for words with a GIF", async () => {
    expect(await postMixComment(ANSWER, "a".repeat(501), undefined, GIF)).toEqual({
      error: "Please keep comments to 500 characters or fewer.",
    });
    expect(yours().insertsInto("mix_comments")).toEqual([]);
    expect(await postMixComment(ANSWER, "a".repeat(500), undefined, GIF)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([
      { answer_id: ANSWER, user_id: testUser.id, body: "a".repeat(500), ...gifColumns(GIF) },
    ]);
  });

  it("doesn't save a GIF whose ID isn't a plain GIPHY ID", async () => {
    for (const id of ["https://evil.example/cat.gif", "../x", "abc-def", "", "a".repeat(65)]) {
      const result = await postMixComment(ANSWER, "Look", undefined, { ...GIF, id });
      expect(result, JSON.stringify(id)).toEqual({ error: expect.any(String) });
    }
    expect(yours().insertsInto("mix_comments")).toEqual([]);
    expect(nextState.refreshes).toBe(0);
    expect(await postMixComment(ANSWER, "Look", undefined, GIF)).toEqual({});
  });

  it("doesn't save a GIF whose width or height isn't a whole number from 1 to 4000", async () => {
    for (const size of [
      { width: 0, height: 100 },
      { width: 100, height: 0 },
      { width: 4001, height: 100 },
      { width: 100, height: 4001 },
      { width: 100.5, height: 100 },
    ]) {
      const result = await postMixComment(ANSWER, "", undefined, { ...GIF, ...size });
      expect(result, JSON.stringify(size)).toEqual({ error: expect.any(String) });
    }
    expect(yours().insertsInto("mix_comments")).toEqual([]);
    expect(await postMixComment(ANSWER, "", undefined, { ...GIF, width: 1, height: 4000 })).toEqual({});
  });

  it("files a GIF reply under the comment, like any reply", async () => {
    expect(await postMixComment(ANSWER, "", SAMS_COMMENT, GIF)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([
      { answer_id: ANSWER, user_id: testUser.id, body: "", parent_id: SAMS_COMMENT, ...gifColumns(GIF) },
    ]);
  });
});

describe("who is told", () => {
  it("tells nobody about an original GIF comment, as for any comment on an answer", async () => {
    expect(await postMixComment(ANSWER, "", undefined, GIF)).toEqual({});
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
  });

  it("tells the person replied to \"… replied to your comment: GIF\" for a GIF-only reply", async () => {
    expect(await postMixComment(ANSWER, "", SAMS_COMMENT, GIF)).toEqual({});
    await runAfter();
    expect(sends()).toEqual([
      {
        to: [SAM],
        kind: "comment",
        message: {
          title: "Radia",
          body: `${testUser.displayName} replied to your comment: GIF`,
          url: `/mix?person=${OWNER}`,
          tag: `reply-${NEW_REPLY}`,
        },
      },
    ]);
  });

  it("uses the words as usual for a reply with a GIF and words", async () => {
    expect(await postMixComment(ANSWER, "haha yes", SAMS_COMMENT, GIF)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([
      { answer_id: ANSWER, user_id: testUser.id, body: "haha yes", parent_id: SAMS_COMMENT, ...gifColumns(GIF) },
    ]);
    await runAfter();
    expect(sends()).toEqual([
      expect.objectContaining({ to: [SAM], message: expect.objectContaining({ body: `${testUser.displayName} replied to your comment: haha yes` }) }),
    ]);
  });
});
