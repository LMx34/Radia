// Comments and likes (src/features/posts/actions.ts). The database decides
// who may comment or like what; these check the tidying, the limits and
// what people are told, and the notification a comment sends the pick's
// owner.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendNotifications } from "@/features/notifications/server";
import { postComment, removeComment, setLike } from "@/features/posts/actions";
import { device, fakePushServices, keysRow } from "../notifications/helpers";
import { createFakeSupabase, fake, type FakeSupabase } from "../support/fake-supabase";
import { nextState, runAfter } from "../support/next";
import { signIn, signOut, testUser } from "../support/user";

const PICK = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const OTHER_PICK = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const COMMENT = "12121212-1212-4121-8121-121212121212";
const NEW_COMMENT = "45454545-4545-4545-8545-454545454545";
const OWNER = "33333333-3333-4333-8333-333333333333"; // whose pick it is
const ALEX = "56565656-5656-4565-8565-565656565656"; // another commenter

// sendNotifications is watched, and reports one device reached unless a test
// lets the real one run (with realSendNotifications below).
vi.mock("@/features/notifications/server", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/features/notifications/server")>();
  return { ...original, sendNotifications: vi.fn(async () => 1) };
});
const sent = vi.mocked(sendNotifications);

// The server's own key (createAdminClient) gets a pretend database of its
// own, so a test can tell what was asked with your login (fake()) from what
// was asked with the server's key (serverDb()).
const serverKey = vi.hoisted(() => ({ db: undefined as FakeSupabase | undefined }));
vi.mock("@/lib/supabase/admin", async () => {
  const { createFakeSupabase: create } = await import("../support/fake-supabase");
  return { createAdminClient: () => (serverKey.db ??= create()).client };
});
function serverDb(): FakeSupabase {
  serverKey.db ??= createFakeSupabase();
  return serverKey.db;
}

// A fresh copy of the real sendNotifications (so no notification keys are
// remembered from an earlier test), which uses the server's key.
async function realSendNotifications() {
  vi.resetModules();
  const actual = await vi.importActual<typeof import("@/features/notifications/server")>("@/features/notifications/server");
  return actual.sendNotifications;
}

// What the database answers unless a test says otherwise: the comment is
// saved with an id, and the pick is someone else's (the owner's).
beforeEach(() => {
  serverKey.db = createFakeSupabase();
  fake().answer("table:comments", { data: { id: NEW_COMMENT } });
  fake().answer("table:picks", { data: { user_id: OWNER } });
});

// The comment notification the owner should get.
const commentMessage = (name: string, start: string, commentId = NEW_COMMENT, pickId = PICK) => ({
  title: "Radia",
  body: `${name} commented on your song: ${start}`,
  url: `/posts/${pickId}`,
  tag: `comment-${commentId}`,
});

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

  it("needs some words (or a GIF)", async () => {
    expect(await postComment(PICK, " \n ")).toEqual({ error: "Write something or choose a GIF." });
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
    expect(await postComment(PICK, undefined as unknown as string)).toEqual({ error: "Write something or choose a GIF." });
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

describe("telling the pick's owner about a comment", () => {
  it("sends the owner, and only the owner, one comment notification, once you've had your reply", async () => {
    expect(await postComment(PICK, "Great tune, been on repeat all week")).toEqual({});
    expect(sent).not.toHaveBeenCalled();
    await runAfter();
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledWith(
      [OWNER],
      "comment",
      commentMessage(testUser.displayName, "Great tune, been on repeat all week"),
    );
  });

  it("shows the start of the comment as it was saved, on one line", async () => {
    await postComment(PICK, "  Great tune,\n\n\n\nbeen on repeat\tall week  ");
    await runAfter();
    expect(sent).toHaveBeenCalledWith(
      [OWNER],
      "comment",
      commentMessage(testUser.displayName, "Great tune, been on repeat all week"),
    );
  });

  it("finds the pick's owner with your own login, never the server's key", async () => {
    await postComment(PICK, "Great tune");
    await runAfter();
    expect(fake().argsOf("table:picks", "eq")).toEqual(["id", PICK]);
    expect(serverDb().wasCalled("table:picks")).toBe(false);
    expect(sent).toHaveBeenCalledWith([OWNER], "comment", commentMessage(testUser.displayName, "Great tune"));
  });

  it("sends nothing for a comment on your own pick", async () => {
    fake().answer("table:comments", { data: { id: COMMENT } }, { data: { id: NEW_COMMENT } });
    fake().answer("table:picks", { data: { user_id: testUser.id } }, { data: { user_id: OWNER } });
    expect(await postComment(PICK, "My song this week")).toEqual({});
    expect(nextState.afterCallbacks).toEqual([]);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
    // ...while your next comment, on someone else's pick, is sent.
    expect(await postComment(OTHER_PICK, "Yours is great too")).toEqual({});
    await runAfter();
    expect(sent.mock.calls).toEqual([
      [[OWNER], "comment", commentMessage(testUser.displayName, "Yours is great too", NEW_COMMENT, OTHER_PICK)],
    ]);
  });

  it("sends nothing for a comment that isn't saved, and says what it always has", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer(
      "table:comments",
      { error: { code: "42501", message: "row-level security" } },
      { error: { code: "XX000", message: "down" } },
      { data: { id: NEW_COMMENT } },
    );
    expect(await postComment(PICK, " \n\n ")).toEqual({ error: "Write something or choose a GIF." });
    expect(await postComment(PICK, "a".repeat(501))).toEqual({ error: "Please keep comments to 500 characters or fewer." });
    expect(await postComment("nope", "Great tune")).toEqual({ error: "Something went wrong. Please refresh the page." });
    expect(await postComment(PICK, "Great tune")).toEqual({ error: "Comments open once this pick is revealed." });
    expect(await postComment(PICK, "Great tune")).toEqual({ error: "We couldn’t post your comment. Please try again." });
    expect(nextState.afterCallbacks).toEqual([]);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
    // ...while the next comment, which is saved, is sent.
    expect(await postComment(PICK, "Great tune, take two")).toEqual({});
    await runAfter();
    expect(sent.mock.calls).toEqual([[[OWNER], "comment", commentMessage(testUser.displayName, "Great tune, take two")]]);
  });

  it("still posts the comment if the pick's owner can't be looked up, telling nobody and logging the problem", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("table:picks", { error: { code: "XX000", message: "down" } });
    expect(await postComment(PICK, "Great tune")).toEqual({});
    expect(fake().argsOf("table:comments", "insert")).toEqual([{ pick_id: PICK, user_id: testUser.id, body: "Great tune" }]);
    expect(nextState.refreshes).toBe(1);
    expect(nextState.afterCallbacks).toEqual([]);
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalled();
  });

  it("still posts the comment when notifications can't be sent (no notification keys)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sent.mockImplementationOnce(await realSendNotifications());
    serverDb().answer("rpc:notification_keys", { data: [] });
    expect(await postComment(PICK, "Great tune")).toEqual({});
    expect(fake().argsOf("table:comments", "insert")).toEqual([{ pick_id: PICK, user_id: testUser.id, body: "Great tune" }]);
    await expect(runAfter()).resolves.toBeUndefined();
    expect(sent).toHaveBeenCalledTimes(1);
    expect(serverDb().wasCalled("rpc:notification_keys")).toBe(true);
    expect(serverDb().wasCalled("table:push_subscriptions")).toBe(false);
  });

  it("still posts the comment when the owner's notification service is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sent.mockImplementationOnce(await realSendNotifications());
    const push = fakePushServices({ "owner-phone": "throw" });
    serverDb().answer("rpc:notification_keys", { data: [keysRow] });
    serverDb().answer("table:notification_settings", { data: [] });
    serverDb().answer("table:push_subscriptions", { data: [device("owner-phone", OWNER)] });
    expect(await postComment(PICK, "Great tune")).toEqual({});
    await expect(runAfter()).resolves.toBeUndefined();
    expect(push.reached()).toEqual(["owner-phone"]);
  });

  it("reaches every device where the owner has turned notifications on", async () => {
    sent.mockImplementationOnce(await realSendNotifications());
    const push = fakePushServices();
    serverDb().answer("rpc:notification_keys", { data: [keysRow] });
    serverDb().answer("table:notification_settings", { data: [] });
    serverDb().answer("table:push_subscriptions", { data: [device("owner-phone", OWNER), device("owner-laptop", OWNER)] });
    await postComment(PICK, "Great tune");
    await runAfter();
    expect(push.reached().sort()).toEqual(["owner-laptop", "owner-phone"]);
    expect(serverDb().argsOf("table:push_subscriptions", "in")).toEqual(["user_id", [OWNER]]);
  });

  it("does nothing, and nothing goes wrong, when the owner has no devices with notifications on", async () => {
    sent.mockImplementationOnce(await realSendNotifications());
    const push = fakePushServices();
    serverDb().answer("rpc:notification_keys", { data: [keysRow] });
    serverDb().answer("table:notification_settings", { data: [] });
    serverDb().answer("table:push_subscriptions", { data: [] });
    expect(await postComment(PICK, "Great tune")).toEqual({});
    await expect(runAfter()).resolves.toBeUndefined();
    expect(serverDb().argsOf("table:push_subscriptions", "in")).toEqual(["user_id", [OWNER]]);
    expect(push.fetchMock).not.toHaveBeenCalled();
  });

  it("sends one notification for each of several comments in a row, from one person or several", async () => {
    const [first, second, third] = [
      "78787878-7878-4787-8787-787878787878",
      "89898989-8989-4898-8898-898989898989",
      "9a9a9a9a-9a9a-49a9-89a9-9a9a9a9a9a9a",
    ];
    fake().answer("table:comments", { data: { id: first } }, { data: { id: second } }, { data: { id: third } });
    await postComment(PICK, "Great tune");
    await postComment(PICK, "Seriously, on repeat");
    signIn({ id: ALEX, displayName: "Alex" });
    await postComment(PICK, "Agreed!");
    await runAfter();
    expect(sent.mock.calls).toEqual([
      [[OWNER], "comment", commentMessage(testUser.displayName, "Great tune", first)],
      [[OWNER], "comment", commentMessage(testUser.displayName, "Seriously, on repeat", second)],
      [[OWNER], "comment", commentMessage("Alex", "Agreed!", third)],
    ]);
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
