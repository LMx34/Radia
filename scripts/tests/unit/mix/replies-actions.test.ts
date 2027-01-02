// Replying to a comment on a Midweek Mix answer (postMixComment(answerId,
// text, replyTo) in src/features/mix/view-actions.ts):
// - `replyTo` is the comment or reply tapped; the reply is always filed under
//   its thread's original comment (parent_id), never under a reply;
// - a comment that can't be found gives "That comment has been deleted." and
//   saves nothing;
// - the same limits and messages as comments;
// - only the person replied to is told ("… replied to your comment: …",
//   opening the stories at that answer, under the comments switch), never
//   you about your own reply, and never the answer's owner as such;
// - someone who can no longer see the owner's answers isn't told (the
//   server's key asks the database), nor are they when that can't be checked;
// - people are looked up with your own login, and if they can't be, or
//   sending fails, the reply stands.
// (Original comments on answers still tell nobody: view-actions.test.ts.)
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendNotifications } from "@/features/notifications/server";
import { postMixComment } from "@/features/mix/view-actions";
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
const server = () => dbs.server as ReplyDb;

const ANSWER = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const PROMPT = "5b0c6a3e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const OWNER = "33333333-3333-4333-8333-333333333333"; // whose answer it is
const SAM = "56565656-5656-4565-8565-565656565656";
const ALEX = "78787878-7878-4787-8787-787878787878";
const SAMS_COMMENT = "12121212-1212-4121-8121-121212121212";
const ALEXS_REPLY = "9a9a9a9a-9a9a-49a9-89a9-9a9a9a9a9a9a"; // a reply to Sam's comment
const OWNERS_COMMENT = "bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc";
const YOUR_COMMENT = "dededede-dede-4ede-8ede-dededededede";
const GONE = "f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0";
const NEW_REPLY = "45454545-4545-4545-8545-454545454545";

const comment = (id: string, userId: string, parentId: string | null = null) => ({
  id,
  answer_id: ANSWER,
  user_id: userId,
  parent_id: parentId,
  body: "Some words",
  created_at: "2026-12-16T03:00:00+00:00",
});

function setUp({ owner = OWNER, gone = [] as string[] } = {}) {
  dbs.yours = createReplyDb();
  dbs.server = createReplyDb();
  server().gives("can_see_posts_of", stillSees(owner, gone));
  yours().holds("mix_answers", [{ id: ANSWER, prompt_id: PROMPT, user_id: owner }]);
  yours().holds("mix_comments", [
    comment(SAMS_COMMENT, SAM),
    comment(ALEXS_REPLY, ALEX, SAMS_COMMENT),
    comment(OWNERS_COMMENT, owner),
    comment(YOUR_COMMENT, testUser.id),
  ]);
  yours().givesIds("mix_comments", NEW_REPLY);
}

// Whether someone can still see the owner's posts, as the database says.
const stillSees = (owner: string, gone: string[]) => (asked: { p_viewer: string; p_owner: string }) =>
  asked.p_owner === owner && !gone.includes(asked.p_viewer);

beforeEach(() => {
  setUp();
  sent.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const replyMessage = (name: string, start: string, owner = OWNER) => ({
  title: "Radia",
  body: `${name} replied to your comment: ${start}`,
  url: `/mix?person=${owner}`,
  tag: `reply-${NEW_REPLY}`,
});
const sends = () => sent.mock.calls.map(([to, kind, message]) => ({ to, kind, message }));
const reply = (body: string, parentId: string) => ({ answer_id: ANSWER, user_id: testUser.id, body, parent_id: parentId });

describe("saving a reply on an answer", () => {
  it("files a reply to an original comment under that comment, as you, and refreshes the page", async () => {
    expect(await postMixComment(ANSWER, "  Totally\n\n\n\nagree  ", SAMS_COMMENT)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([reply("Totally\n\nagree", SAMS_COMMENT)]);
    expect(nextState.refreshes).toBe(1);
  });

  it("files a reply to a reply under the thread's original comment, never under the reply", async () => {
    expect(await postMixComment(ANSWER, "Ha, same", ALEXS_REPLY)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([reply("Ha, same", SAMS_COMMENT)]);
  });

  it("says \"That comment has been deleted.\" when the comment can't be found, saving and sending nothing", async () => {
    expect(await postMixComment(ANSWER, "Too late?", GONE)).toEqual({ error: "That comment has been deleted." });
    expect(yours().insertsInto("mix_comments")).toEqual([]);
    expect(nextState.refreshes).toBe(0);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
  });

  it("keeps the comments' limits and messages: some words, and up to 500 characters", async () => {
    expect(await postMixComment(ANSWER, " \n ", SAMS_COMMENT)).toEqual({ error: "Write something or choose a GIF." });
    expect(await postMixComment(ANSWER, "a".repeat(501), SAMS_COMMENT)).toEqual({
      error: "Please keep comments to 500 characters or fewer.",
    });
    expect(yours().insertsInto("mix_comments")).toEqual([]);
    expect(await postMixComment(ANSWER, "🎵".repeat(500), SAMS_COMMENT)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([reply("🎵".repeat(500), SAMS_COMMENT)]);
  });

  it("says \"You can’t comment on this answer.\" when the rules refuse it, sending nothing", async () => {
    yours().failInserts("mix_comments", { code: "42501", message: "row-level security" });
    expect(await postMixComment(ANSWER, "Hello", SAMS_COMMENT)).toEqual({ error: "You can’t comment on this answer." });
    expect(yours().insertsInto("mix_comments")).toEqual([reply("Hello", SAMS_COMMENT)]);
    expect(nextState.refreshes).toBe(0);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
  });
});

describe("who is told about a reply on an answer", () => {
  it("tells the person replied to, and only them, once you've had your answer", async () => {
    expect(await postMixComment(ANSWER, "Totally agree", SAMS_COMMENT)).toEqual({});
    expect(sent).not.toHaveBeenCalled();
    await runAfter();
    expect(sends()).toEqual([{ to: [SAM], kind: "comment", message: replyMessage(testUser.displayName, "Totally agree") }]);
  });

  it("replying to a reply tells the person whose reply you tapped, not the original comment's author", async () => {
    await postMixComment(ANSWER, "Ha, same", ALEXS_REPLY);
    await runAfter();
    expect(sends()).toEqual([{ to: [ALEX], kind: "comment", message: replyMessage(testUser.displayName, "Ha, same") }]);
  });

  it("tells the answer's owner when they're the one replied to, with the reply notification", async () => {
    await postMixComment(ANSWER, "Love your pick", OWNERS_COMMENT);
    await runAfter();
    expect(sends()).toEqual([{ to: [OWNER], kind: "comment", message: replyMessage(testUser.displayName, "Love your pick") }]);
  });

  it("replying on your own answer tells the person replied to, opening the stories at your answer", async () => {
    setUp({ owner: testUser.id });
    await postMixComment(ANSWER, "Thanks!", SAMS_COMMENT);
    await runAfter();
    expect(sends()).toEqual([
      { to: [SAM], kind: "comment", message: replyMessage(testUser.displayName, "Thanks!", testUser.id) },
    ]);
  });

  it("replying to your own comment tells nobody", async () => {
    expect(await postMixComment(ANSWER, "Adding to that", YOUR_COMMENT)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([reply("Adding to that", YOUR_COMMENT)]);
    expect(nextState.afterCallbacks).toEqual([]);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
  });

  it("doesn't tell the person replied to once they can no longer see the answer", async () => {
    setUp({ gone: [SAM] });
    expect(await postMixComment(ANSWER, "Totally agree", SAMS_COMMENT)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([reply("Totally agree", SAMS_COMMENT)]);
    await runAfter();
    expect(sends()).toEqual([]);
  });

  it("doesn't tell the person replied to when it can't be checked whether they can still see the answer", async () => {
    server().failRpc("can_see_posts_of", { code: "XX000", message: "down" });
    expect(await postMixComment(ANSWER, "Totally agree", SAMS_COMMENT)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([reply("Totally agree", SAMS_COMMENT)]);
    expect(nextState.refreshes).toBe(1);
    await runAfter();
    expect(sends()).toEqual([]);
  });

  it("asks about the person replied to and the answer's owner, with the server's key, and tells them when they can see it", async () => {
    await postMixComment(ANSWER, "Ha, same", ALEXS_REPLY);
    await runAfter();
    expect(server().rpcCalls("can_see_posts_of")).toContainEqual({ p_viewer: ALEX, p_owner: OWNER });
    expect(yours().rpcCalls("can_see_posts_of")).toEqual([]);
    expect(sends()).toEqual([{ to: [ALEX], kind: "comment", message: replyMessage(testUser.displayName, "Ha, same") }]);
  });

  it("looks people up with your own login, never the server's key", async () => {
    await postMixComment(ANSWER, "Totally agree", SAMS_COMMENT);
    await runAfter();
    expect(sends()).toHaveLength(1);
    expect(server().used("mix_comments")).toBe(false);
    expect(server().used("mix_answers")).toBe(false);
    expect(server().used("profiles")).toBe(false);
  });

  it("still saves the reply when the answer's owner can't be looked up", async () => {
    yours().failReads("mix_answers", { code: "XX000", message: "down" });
    expect(await postMixComment(ANSWER, "Totally agree", SAMS_COMMENT)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([reply("Totally agree", SAMS_COMMENT)]);
    expect(nextState.refreshes).toBe(1);
    await runAfter().catch(() => {});
    expect(sends()).toEqual([]); // it can't be checked who still sees it
  });

  it("still saves the reply when the notification can't be sent", async () => {
    sent.mockRejectedValue(new Error("the notification services are down"));
    expect(await postMixComment(ANSWER, "Totally agree", SAMS_COMMENT)).toEqual({});
    expect(yours().insertsInto("mix_comments")).toEqual([reply("Totally agree", SAMS_COMMENT)]);
    expect(nextState.refreshes).toBe(1);
    await runAfter().catch(() => {});
  });
});
