// Replying to a comment on a post (postComment(pickId, text, replyTo) in
// src/features/posts/actions.ts):
// - `replyTo` is the comment or reply tapped; the reply is always filed under
//   its thread's original comment (parent_id), never under a reply;
// - a comment that can't be found (deleted while you were writing) gives
//   "That comment has been deleted." and saves nothing;
// - the same limits and messages as comments;
// - who is told: the person replied to gets "… replied to your comment: …",
//   and the post's owner still gets "… commented on your song: …", unless
//   they're the person replied to or the one replying. Nobody gets two for
//   one reply, and nobody is told about their own reply. Both go under the
//   comments switch, after you've had your answer, and are looked up with
//   your own login;
// - someone who can no longer see the owner's posts isn't told (the server's
//   key asks the database), nor is anyone when that can't be checked;
// - if those people can't be looked up, or sending fails, the reply stands.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendNotifications } from "@/features/notifications/server";
import { postComment } from "@/features/posts/actions";
import { nextState, runAfter } from "../support/next";
import { testUser } from "../support/user";
import { createReplyDb, type ReplyDb } from "./reply-db";

vi.mock("@/features/notifications/server", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/features/notifications/server")>();
  return { ...original, sendNotifications: vi.fn(async () => 1) };
});
const sent = vi.mocked(sendNotifications);

// Your login (createClient) and the server's key (createAdminClient) each
// get a pretend database of their own.
const dbs = vi.hoisted(() => ({ yours: undefined as unknown, server: undefined as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => (dbs.yours as ReplyDb).client }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => (dbs.server as ReplyDb).client }));
const yours = () => dbs.yours as ReplyDb;
const server = () => dbs.server as ReplyDb;

const PICK = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const OWNER = "33333333-3333-4333-8333-333333333333"; // whose pick it is
const SAM = "56565656-5656-4565-8565-565656565656";
const ALEX = "78787878-7878-4787-8787-787878787878";
const SAMS_COMMENT = "12121212-1212-4121-8121-121212121212";
const ALEXS_REPLY = "9a9a9a9a-9a9a-49a9-89a9-9a9a9a9a9a9a"; // a reply to Sam's comment
const OWNERS_COMMENT = "bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc";
const YOUR_COMMENT = "dededede-dede-4ede-8ede-dededededede";
const GONE = "f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0"; // a comment that's been deleted
const NEW_REPLY = "45454545-4545-4545-8545-454545454545";

const comment = (id: string, userId: string, parentId: string | null = null) => ({
  id,
  pick_id: PICK,
  user_id: userId,
  parent_id: parentId,
  body: "Some words",
  created_at: "2026-12-20T03:00:00+00:00",
});

// The pick (someone else's, the owner's) and its comments, as your login sees them.
function setUp({ owner = OWNER, gone = [] as string[] } = {}) {
  dbs.yours = createReplyDb();
  dbs.server = createReplyDb();
  server().gives("can_see_posts_of", stillSees(owner, gone));
  yours().holds("picks", [{ id: PICK, user_id: owner, reveal_at: "2026-12-20T03:00:00+00:00" }]);
  yours().holds("comments", [
    comment(SAMS_COMMENT, SAM),
    comment(ALEXS_REPLY, ALEX, SAMS_COMMENT),
    comment(OWNERS_COMMENT, owner),
    comment(YOUR_COMMENT, testUser.id),
  ]);
  yours().givesIds("comments", NEW_REPLY);
}

// Whether someone can still see the owner's posts, as the database says.
const stillSees = (owner: string, gone: string[]) => (asked: { p_viewer: string; p_owner: string }) =>
  asked.p_owner === owner && !gone.includes(asked.p_viewer);

beforeEach(() => {
  setUp();
  sent.mockClear();
});

const replyMessage = (name: string, start: string) => ({
  title: "Radia",
  body: `${name} replied to your comment: ${start}`,
  url: `/posts/${PICK}`,
  tag: `reply-${NEW_REPLY}`,
});
const commentMessage = (name: string, start: string) => ({
  title: "Radia",
  body: `${name} commented on your song: ${start}`,
  url: `/posts/${PICK}`,
  tag: `comment-${NEW_REPLY}`,
});

// Everyone sent anything, with what.
const sends = () => sent.mock.calls.map(([to, kind, message]) => ({ to, kind, message }));

describe("saving a reply", () => {
  it("files a reply to an original comment under that comment, as you, and refreshes the page", async () => {
    expect(await postComment(PICK, "  Totally\n\n\n\nagree  ", SAMS_COMMENT)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "Totally\n\nagree", parent_id: SAMS_COMMENT },
    ]);
    expect(nextState.refreshes).toBe(1);
  });

  it("files a reply to a reply under the thread's original comment, never under the reply", async () => {
    expect(await postComment(PICK, "Ha, same", ALEXS_REPLY)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "Ha, same", parent_id: SAMS_COMMENT },
    ]);
  });

  it("says \"That comment has been deleted.\" when the comment can't be found, saving and sending nothing", async () => {
    expect(await postComment(PICK, "Too late?", GONE)).toEqual({ error: "That comment has been deleted." });
    expect(yours().insertsInto("comments")).toEqual([]);
    expect(nextState.refreshes).toBe(0);
    expect(nextState.afterCallbacks).toEqual([]);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
  });

  it("keeps the comments' limits and messages: some words, and up to 500 characters", async () => {
    expect(await postComment(PICK, " \n ", SAMS_COMMENT)).toEqual({ error: "Write something or choose a GIF." });
    expect(await postComment(PICK, "a".repeat(501), SAMS_COMMENT)).toEqual({
      error: "Please keep comments to 500 characters or fewer.",
    });
    expect(yours().insertsInto("comments")).toEqual([]);
    expect(await postComment(PICK, "🎸".repeat(500), SAMS_COMMENT)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "🎸".repeat(500), parent_id: SAMS_COMMENT },
    ]);
  });

  it("says comments open once the pick is revealed when the rules refuse it", async () => {
    yours().failInserts("comments", { code: "42501", message: "row-level security" });
    expect(await postComment(PICK, "Early", SAMS_COMMENT)).toEqual({ error: "Comments open once this pick is revealed." });
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "Early", parent_id: SAMS_COMMENT },
    ]);
    expect(nextState.refreshes).toBe(0);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
  });

  it("gives the general message for anything else, sending nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    yours().failInserts("comments", { code: "XX000", message: "down" });
    expect(await postComment(PICK, "Hello", SAMS_COMMENT)).toEqual({ error: "We couldn’t post your comment. Please try again." });
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "Hello", parent_id: SAMS_COMMENT },
    ]);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
  });
});

describe("who is told about a reply", () => {
  it("tells the person replied to, and the post's owner, once each, after you've had your answer", async () => {
    expect(await postComment(PICK, "Totally agree", SAMS_COMMENT)).toEqual({});
    expect(sent).not.toHaveBeenCalled();
    await runAfter();
    expect(sends()).toHaveLength(2);
    expect(sends()).toEqual(
      expect.arrayContaining([
        { to: [SAM], kind: "comment", message: replyMessage(testUser.displayName, "Totally agree") },
        { to: [OWNER], kind: "comment", message: commentMessage(testUser.displayName, "Totally agree") },
      ]),
    );
  });

  it("replying to a reply tells the person whose reply you tapped, not the original comment's author", async () => {
    await postComment(PICK, "Ha, same", ALEXS_REPLY);
    await runAfter();
    const told = sends();
    expect(told).toContainEqual({ to: [ALEX], kind: "comment", message: replyMessage(testUser.displayName, "Ha, same") });
    expect(told.flatMap((send) => send.to)).not.toContain(SAM);
  });

  it("the start of the reply is on one line and cut after 40 characters, as for comments", async () => {
    await postComment(PICK, "Saw them live last year\n\n\nand it was the best night ever", SAMS_COMMENT);
    await runAfter();
    expect(sends()).toContainEqual({
      to: [SAM],
      kind: "comment",
      message: replyMessage(testUser.displayName, "Saw them live last year and it was the b…"),
    });
  });

  it("the post's owner, replied to, gets only the reply notification", async () => {
    await postComment(PICK, "Love your pick", OWNERS_COMMENT);
    await runAfter();
    expect(sends()).toEqual([{ to: [OWNER], kind: "comment", message: replyMessage(testUser.displayName, "Love your pick") }]);
  });

  it("replying on your own post tells only the person replied to", async () => {
    setUp({ owner: testUser.id });
    await postComment(PICK, "Thanks!", SAMS_COMMENT);
    await runAfter();
    expect(sends()).toEqual([{ to: [SAM], kind: "comment", message: replyMessage(testUser.displayName, "Thanks!") }]);
  });

  it("replying to your own comment tells only the post's owner, with the comment notification", async () => {
    await postComment(PICK, "Also this bit", YOUR_COMMENT);
    await runAfter();
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "Also this bit", parent_id: YOUR_COMMENT },
    ]);
    expect(sends()).toEqual([{ to: [OWNER], kind: "comment", message: commentMessage(testUser.displayName, "Also this bit") }]);
  });

  it("replying to your own comment on your own post tells nobody", async () => {
    setUp({ owner: testUser.id });
    expect(await postComment(PICK, "Adding to that", YOUR_COMMENT)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "Adding to that", parent_id: YOUR_COMMENT },
    ]);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
  });

  it("doesn't tell the person replied to once they can no longer see the post, but still tells its owner", async () => {
    setUp({ gone: [SAM] });
    expect(await postComment(PICK, "Totally agree", SAMS_COMMENT)).toEqual({});
    expect(yours().insertsInto("comments")).toHaveLength(1);
    await runAfter();
    expect(sends()).toEqual([{ to: [OWNER], kind: "comment", message: commentMessage(testUser.displayName, "Totally agree") }]);
  });

  it("doesn't tell the person replied to when it can't be checked whether they can still see the post, but still tells its owner", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server().failRpc("can_see_posts_of", { code: "XX000", message: "down" });
    expect(await postComment(PICK, "Totally agree", SAMS_COMMENT)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "Totally agree", parent_id: SAMS_COMMENT },
    ]);
    expect(nextState.refreshes).toBe(1);
    await runAfter();
    expect(sends()).toEqual([{ to: [OWNER], kind: "comment", message: commentMessage(testUser.displayName, "Totally agree") }]);
  });

  it("tells nobody when the post's owner can't be looked up, as it can't be checked who still sees it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    yours().failReads("picks", { code: "XX000", message: "down" });
    expect(await postComment(PICK, "Totally agree", SAMS_COMMENT)).toEqual({});
    expect(yours().insertsInto("comments")).toHaveLength(1);
    await runAfter();
    expect(sends()).toEqual([]);
  });

  it("asks about the person replied to and the post's owner, with the server's key, and tells them when they can see it", async () => {
    await postComment(PICK, "Ha, same", ALEXS_REPLY);
    await runAfter();
    expect(server().rpcCalls("can_see_posts_of")).toContainEqual({ p_viewer: ALEX, p_owner: OWNER });
    expect(yours().rpcCalls("can_see_posts_of")).toEqual([]);
    expect(sends()).toContainEqual({ to: [ALEX], kind: "comment", message: replyMessage(testUser.displayName, "Ha, same") });
  });

  it("looks people up with your own login, never the server's key", async () => {
    await postComment(PICK, "Totally agree", SAMS_COMMENT);
    await runAfter();
    expect(sends()).toHaveLength(2);
    expect(server().used("comments")).toBe(false);
    expect(server().used("picks")).toBe(false);
    expect(server().used("profiles")).toBe(false);
  });

  it("still saves the reply when the post's owner can't be looked up, without telling the owner", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    yours().failReads("picks", { code: "XX000", message: "down" });
    expect(await postComment(PICK, "Totally agree", SAMS_COMMENT)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "Totally agree", parent_id: SAMS_COMMENT },
    ]);
    expect(nextState.refreshes).toBe(1);
    await runAfter();
    expect(sends().some((send) => send.message.body.includes("commented on your song"))).toBe(false);
  });

  it("still saves the reply when the notifications can't be sent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sent.mockRejectedValue(new Error("the notification services are down"));
    expect(await postComment(PICK, "Totally agree", SAMS_COMMENT)).toEqual({});
    expect(yours().insertsInto("comments")).toEqual([
      { pick_id: PICK, user_id: testUser.id, body: "Totally agree", parent_id: SAMS_COMMENT },
    ]);
    expect(nextState.refreshes).toBe(1);
    await runAfter().catch(() => {});
  });
});
