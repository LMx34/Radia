// Saving comments and likes on posts and Midweek Mix answers, where the two
// must behave the same (postComment and setLike in features/posts/actions,
// postMixComment and setMixLike in features/mix): the order things are
// refused in, a comment replied to that's gone, one refresh after a save and
// none otherwise, nobody told when nothing's saved, and everything done with
// your own login. The rest is in ../posts/*actions.test.ts and
// ../mix/*actions.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setMixLike } from "@/features/mix/actions";
import { postMixComment, setMixCommentLike } from "@/features/mix/view-actions";
import { sendNotifications } from "@/features/notifications/server";
import { postComment, removeComment, setCommentLike, setLike } from "@/features/posts/actions";
import type { CommentGif } from "@/lib/gifs";
import { createReplyDb, type ReplyDb } from "../posts/reply-db";
import { fake } from "../support/fake-supabase";
import { nextState, runAfter } from "../support/next";
import { signOut, testUser } from "../support/user";
import { DANCE, JORDAN, SAM } from "./people";

vi.mock("@/features/notifications/server", async (original) => ({
  ...(await original<typeof import("@/features/notifications/server")>()),
  sendNotifications: vi.fn(async () => 1),
}));
const sent = vi.mocked(sendNotifications);

// Your login reads and writes this; the server's key still gets fake().
const login = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => (login.db as ReplyDb).client }));
const db = () => login.db as ReplyDb;

const THING = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d"; // the post or answer
const OTHER_THING = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const SAMS_COMMENT = "12121212-1212-4121-8121-121212121212";
const ELSEWHERE = "bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc"; // a comment on the other post or answer
const NEW_COMMENT = "45454545-4545-4545-8545-454545454545";
const BAD_GIF = { id: "../evil", title: null, width: 10, height: 10 } as CommentGif;

const BAD_ID = "Something went wrong. Please refresh the page.";
const GIF_NOT_VALID = "That GIF can’t be used. Please choose another.";
const NOTHING = "Write something or choose a GIF.";
const TOO_LONG = "Please keep comments to 500 characters or fewer.";
const GONE = "That comment has been deleted.";
const COULDNT_POST = "We couldn’t post your comment. Please try again.";

const KINDS = [
  { kind: "a post", save: postComment, like: setLike, comments: "comments", likes: "likes", things: "picks", column: "pick_id" },
  { kind: "a mix answer", save: postMixComment, like: setMixLike, comments: "mix_comments", likes: "mix_likes", things: "mix_answers", column: "answer_id" },
];

// Everything that can be liked: those, and the comments on them.
const LIKED = [
  ...KINDS,
  { kind: "a comment on a post", like: setCommentLike, likes: "comment_likes", column: "comment_id" },
  { kind: "a comment on a mix answer", like: setMixCommentLike, likes: "mix_comment_likes", column: "comment_id" },
];

let logged = vi.spyOn(console, "error");

beforeEach(() => {
  login.db = createReplyDb();
  for (const { comments, things, column } of KINDS) {
    db().holds(things, [THING, OTHER_THING].map((id) => ({ id, user_id: JORDAN.id })));
    db().holds(comments, [
      { id: SAMS_COMMENT, [column]: THING, user_id: SAM.id, parent_id: null },
      { id: ELSEWHERE, [column]: OTHER_THING, user_id: SAM.id, parent_id: null },
    ]);
    db().givesIds(comments, NEW_COMMENT);
  }
  sent.mockClear();
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});

async function expectNothingHappened(comments: string) {
  expect(db().insertsInto(comments)).toEqual([]);
  await expectNobodyKnows();
}
async function expectNobodyKnows() {
  expect(nextState.refreshes).toBe(0);
  await runAfter();
  expect(sent).not.toHaveBeenCalled();
}

describe.each(KINDS)("commenting on $kind", ({ save, comments, things }) => {
  it.each([
    ["an ID that isn't one, before anything else", "nope", "", undefined, BAD_GIF, BAD_ID],
    ["a GIF that isn't valid, before too many characters", THING, "a".repeat(501), undefined, BAD_GIF, GIF_NOT_VALID],
    ["a GIF that isn't valid, before nothing to post", THING, " ", undefined, BAD_GIF, GIF_NOT_VALID],
    ["nothing to post, before a comment that's gone", THING, " \n ", "nope", undefined, NOTHING],
    ["more than 500 characters, before a comment that's gone", THING, "a".repeat(501), "nope", undefined, TOO_LONG],
  ])("refuses %s, reading and saving nothing", async (_what, id, text, replyTo, gif, error) => {
    expect(await save(id, text, replyTo, gif)).toEqual({ error });
    expect(db().queries).toEqual([]);
    await expectNothingHappened(comments);
  });

  it("counts 500 characters after tidying, an emoji as one", async () => {
    const text = `  ${"🎸".repeat(248)}\n\n\n\n\n${"🎸".repeat(250)}  `;
    expect(await save(THING, text)).toEqual({});
    expect(db().insertsInto(comments)).toEqual([expect.objectContaining({ body: `${"🎸".repeat(248)}\n\n${"🎸".repeat(250)}` })]);
    expect(nextState.refreshes).toBe(1);
  });

  it.each([
    ["isn't a UUID", "nope"],
    ["is on another post or answer", ELSEWHERE],
  ])("says the comment replied to has been deleted when it %s, saving nothing", async (_what, replyTo) => {
    expect(await save(THING, "Too late?", replyTo)).toEqual({ error: GONE });
    await expectNothingHappened(comments);
  });

  it("says so too when the comment is deleted just before the reply saves, telling nobody", async () => {
    db().failInserts(comments, { code: "23503", message: "foreign key" });
    expect(await save(THING, "Too late?", SAMS_COMMENT)).toEqual({ error: GONE });
    expect(db().insertsInto(comments)).toHaveLength(1);
    await expectNobodyKnows();
  });

  it("says it couldn't post when the comment replied to can't be looked up, saving nothing", async () => {
    db().failReads(comments, { code: "XX000", message: "down" });
    expect(await save(THING, "Hello?", SAMS_COMMENT)).toEqual({ error: COULDNT_POST });
    await expectNothingHappened(comments);
  });

  it.each([
    ["a comment", undefined],
    ["a reply", SAMS_COMMENT],
  ])("says it couldn't post %s when saving fails for another reason, telling nobody", async (_what, replyTo) => {
    db().failInserts(comments, { code: "XX000", message: "down" });
    expect(await save(THING, "Hello?", replyTo)).toEqual({ error: COULDNT_POST });
    await expectNobodyKnows();
  });

  it.each([
    ["a comment", undefined, undefined],
    ["a reply", SAMS_COMMENT, undefined],
    ["a GIF reply", SAMS_COMMENT, DANCE],
  ])("refreshes the page once after saving %s", async (_what, replyTo, gif) => {
    expect(await save(THING, "Lovely", replyTo, gif)).toEqual({});
    expect(nextState.refreshes).toBe(1);
  });

  it("still saves a reply, telling the owner nothing, when the owner can't be looked up", async () => {
    db().failReads(things, { code: "XX000", message: "down" });
    expect(await save(THING, "Lovely", SAMS_COMMENT)).toEqual({});
    expect(db().insertsInto(comments)).toEqual([expect.objectContaining({ body: "Lovely", parent_id: SAMS_COMMENT })]);
    expect(nextState.refreshes).toBe(1);
    await runAfter();
    expect(sent.mock.calls.flatMap(([to]) => to)).not.toContain(JORDAN.id);
  });

  it("never writes the comment, or anyone's name or email, in the server's log", async () => {
    db().failReads(things, { code: "XX000", message: "down" });
    await save(THING, "Marmalade skies", SAMS_COMMENT);
    db().failInserts(comments, { code: "XX000", message: "down" });
    await save(THING, "Marmalade skies");
    await save(THING, "Marmalade skies", SAMS_COMMENT);
    expect(logged).toHaveBeenCalled();
    const lines = logged.mock.calls.flat().map((part) => (part instanceof Error ? part.message : JSON.stringify(part))).join(" ");
    for (const secret of ["Marmalade", testUser.displayName, testUser.email]) expect(lines).not.toContain(secret);
  });

  it("uses only your own login, and the server's key only to ask whether the person replied to can still see it", async () => {
    await save(THING, "Lovely", SAMS_COMMENT);
    await runAfter();
    expect(db().insertsInto(comments)).toHaveLength(1);
    expect([...new Set(fake().calls.map((call) => call.key))]).toEqual(["rpc:can_see_posts_of"]);
  });
});

describe.each(LIKED)("liking $kind", ({ like, likes, column }) => {
  const queries = () => db().queries.filter((query) => query.table === likes);

  it("saves one like as you, and refreshes the page once", async () => {
    expect(await like(THING, true)).toEqual({ ok: true });
    expect(db().insertsInto(likes)).toEqual([{ [column]: THING, user_id: testUser.id }]);
    expect(nextState.refreshes).toBe(1);
  });

  it("counts a like that's already there as saved, and refreshes", async () => {
    db().failInserts(likes, { code: "23505", message: "duplicate key" });
    expect(await like(THING, true)).toEqual({ ok: true });
    expect(nextState.refreshes).toBe(1);
  });

  it("unlikes by removing only your own like, and refreshes the page once", async () => {
    expect(await like(THING, false)).toEqual({ ok: true });
    expect(db().insertsInto(likes)).toEqual([]);
    const [query, ...others] = queries();
    expect(others).toEqual([]);
    expect(query!.calls.some((call) => call.method === "delete")).toBe(true);
    const filters = query!.calls.flatMap(({ method, args }) =>
      method === "eq" ? [[args[0], args[1]]] : method === "match" ? Object.entries(args[0] as object) : [],
    );
    expect(Object.fromEntries(filters)).toEqual({ [column]: THING, user_id: testUser.id });
    expect(nextState.refreshes).toBe(1);
  });

  it.each(["42501", "23503", "XX000"])("reports a like that fails (%s) as not saved, without refreshing", async (code) => {
    db().failInserts(likes, { code, message: "no" });
    expect(await like(THING, true)).toEqual({ ok: false });
    expect(nextState.refreshes).toBe(0);
  });

  it("reports an ID that isn't a UUID as not saved, asking the database nothing", async () => {
    expect(await like("nope", true)).toEqual({ ok: false });
    expect(await like("nope", false)).toEqual({ ok: false });
    expect(db().queries).toEqual([]);
    expect(nextState.refreshes).toBe(0);
  });

  it("tells nobody, and never uses the server's key", async () => {
    await like(THING, true);
    await like(THING, false);
    await runAfter();
    expect(queries()).toHaveLength(2);
    expect(sent).not.toHaveBeenCalled();
    expect(fake().calls).toEqual([]);
  });
});

describe("an unlike or a delete that fails", () => {
  // reply-db.ts can't make a delete fail, so the shared fake answers here.
  beforeEach(() => {
    login.db = fake();
  });

  it.each(LIKED)("reports unliking $kind as not saved, without refreshing", async ({ like, likes }) => {
    fake().answer(`table:${likes}`, { error: { code: "XX000", message: "down" } });
    expect(await like(THING, false)).toEqual({ ok: false });
    expect(nextState.refreshes).toBe(0);
  });

  it("refreshes the page after deleting a comment, and not when it fails", async () => {
    expect(await removeComment(SAMS_COMMENT)).toEqual({ ok: true });
    expect(nextState.refreshes).toBe(1);
    fake().answer("table:comments", { error: { code: "XX000", message: "down" } });
    expect(await removeComment(SAMS_COMMENT)).toEqual({ ok: false });
    expect(await removeComment("nope")).toEqual({ ok: false });
    expect(nextState.refreshes).toBe(1);
  });
});

describe("what a refusal by the database's rules says", () => {
  it.each([
    ["a post", postComment, "comments", "Comments open once this pick is revealed."],
    ["a mix answer", postMixComment, "mix_comments", "You can’t comment on this answer."],
  ] as const)("on %s, for a comment and a reply alike", async (_kind, save, table, error) => {
    db().failInserts(table, { code: "42501", message: "row-level security" });
    expect(await save(THING, "Hello")).toEqual({ error });
    expect(await save(THING, "Hello", SAMS_COMMENT)).toEqual({ error });
    await expectNobodyKnows();
  });
});

describe("logged out", () => {
  it("every action goes to log in, and saves nothing", async () => {
    signOut();
    for (const { save } of KINDS) {
      await expect(save(THING, "Hello")).rejects.toMatchObject({ url: "/login" });
      await expect(save(THING, "Hello", SAMS_COMMENT, DANCE)).rejects.toMatchObject({ url: "/login" });
    }
    for (const { like } of LIKED) {
      await expect(like(THING, true)).rejects.toMatchObject({ url: "/login" });
      await expect(like(THING, false)).rejects.toMatchObject({ url: "/login" });
    }
    await expect(removeComment(SAMS_COMMENT)).rejects.toMatchObject({ url: "/login" });
    expect(db().queries).toEqual([]);
  });
});
