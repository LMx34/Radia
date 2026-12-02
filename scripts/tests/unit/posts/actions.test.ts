// Comments and likes (src/features/posts/actions.ts). The database decides
// who may comment or like what; these check the tidying, the limits and
// what people are told.
import { describe, expect, it, vi } from "vitest";
import { postComment, removeComment, setLike } from "@/features/posts/actions";
import { fake } from "../support/fake-supabase";
import { nextState } from "../support/next";
import { signOut, testUser } from "../support/user";

const PICK = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const COMMENT = "12121212-1212-4121-8121-121212121212";

describe("posting a comment", () => {
  it("saves it as you, tidied, and refreshes the page", async () => {
    expect(await postComment(PICK, "  Great\n\n\n\n\npick!  ")).toEqual({});
    expect(fake().argsOf("table:comments", "insert")).toEqual([{ pick_id: PICK, user_id: testUser.id, body: "Great\n\npick!" }]);
    expect(nextState.refreshes).toBe(1);
  });

  it("keeps single line breaks and one blank line", async () => {
    await postComment(PICK, "one\ntwo\n\nthree");
    expect(fake().argsOf("table:comments", "insert")).toEqual([expect.objectContaining({ body: "one\ntwo\n\nthree" })]);
  });

  it("needs some words", async () => {
    expect(await postComment(PICK, " \n ")).toEqual({ error: "Please write a comment first." });
    expect(fake().wasCalled("table:comments")).toBe(false);
  });

  it("allows 500 characters, counting an emoji as one, and refuses 501", async () => {
    expect(await postComment(PICK, "🎸".repeat(500))).toEqual({});
    expect(await postComment(PICK, "a".repeat(501))).toEqual({ error: "Please keep comments to 500 characters or fewer." });
  });

  it("refuses a pick ID that isn't one", async () => {
    expect(await postComment("nope", "hi")).toEqual({ error: "Something went wrong. Please refresh the page." });
    expect(fake().wasCalled("table:comments")).toBe(false);
  });

  it("copes with no text at all", async () => {
    expect(await postComment(PICK, undefined as unknown as string)).toEqual({ error: "Please write a comment first." });
  });

  it("explains a refusal from the rules (the pick isn't revealed, or isn't yours to see)", async () => {
    fake().answer("table:comments", { error: { code: "42501", message: "row-level security" } });
    expect(await postComment(PICK, "hi")).toEqual({ error: "Comments open once this pick is revealed." });
    expect(nextState.refreshes).toBe(0);
  });

  it("gives a general message for anything else", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("table:comments", { error: { code: "XX000", message: "down" } });
    expect(await postComment(PICK, "hi")).toEqual({ error: "We couldn’t post your comment. Please try again." });
  });
});

describe("deleting a comment", () => {
  it("asks the database to delete it (it checks whose it is)", async () => {
    expect(await removeComment(COMMENT)).toEqual({ ok: true });
    expect(fake().argsOf("table:comments", "eq")).toEqual(["id", COMMENT]);
  });

  it("says when it didn't work", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await removeComment("nope")).toEqual({ ok: false });
    fake().answer("table:comments", { error: { code: "XX000", message: "down" } });
    expect(await removeComment(COMMENT)).toEqual({ ok: false });
  });
});

describe("likes", () => {
  it("likes a pick as you", async () => {
    expect(await setLike(PICK, true)).toEqual({ ok: true });
    expect(fake().argsOf("table:likes", "insert")).toEqual([{ pick_id: PICK, user_id: testUser.id }]);
  });

  it("treats a like that's already there (from another tab) as done", async () => {
    fake().answer("table:likes", { error: { code: "23505", message: "duplicate key" } });
    expect(await setLike(PICK, true)).toEqual({ ok: true });
  });

  it("unliking removes only your own like", async () => {
    expect(await setLike(PICK, false)).toEqual({ ok: true });
    const filters = fake().callsFor("table:likes").filter((call) => call.method === "eq").map((call) => call.args);
    expect(filters).toEqual([
      ["pick_id", PICK],
      ["user_id", testUser.id],
    ]);
  });

  it("says when the database refused, so the heart goes back", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("table:likes", { error: { code: "42501", message: "your own pick" } });
    expect(await setLike(PICK, true)).toEqual({ ok: false });
    expect(nextState.refreshes).toBe(0);
  });

  it("refuses a pick ID that isn't one", async () => {
    expect(await setLike("nope", true)).toEqual({ ok: false });
    expect(fake().calls).toEqual([]);
  });
});

describe("logged out", () => {
  it("every action sends you to log in", async () => {
    signOut();
    await expect(postComment(PICK, "hi")).rejects.toMatchObject({ url: "/login" });
    await expect(removeComment(COMMENT)).rejects.toMatchObject({ url: "/login" });
    await expect(setLike(PICK, true)).rejects.toMatchObject({ url: "/login" });
    expect(fake().calls).toEqual([]);
  });
});
