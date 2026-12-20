// Viewing the Midweek Mix's answers (src/features/mix/view-actions.ts), as the
// signed-in person:
// - markMixViewed records that you've been shown an answer (and never
//   refreshes the page);
// - postMixComment tidies and checks a comment, writes it as you and
//   refreshes, and never sends a notification.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendNotifications } from "@/features/notifications/server";
import { markMixViewed, postMixComment } from "@/features/mix/view-actions";
import { fake } from "../support/fake-supabase";
import { nextState } from "../support/next";
import { signIn, signOut, testUser } from "../support/user";
import { insertedInto } from "../lib/db/helpers";
import { rejection } from "./answer-kit";

const VIEWS = "table:mix_views";
const COMMENTS = "table:mix_comments";
const ANSWER = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const SOMEONE_ELSE = "99999999-9999-4999-8999-999999999999";

vi.mock("@/features/notifications/server", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/features/notifications/server")>();
  return { ...original, sendNotifications: vi.fn(async () => 1) };
});
const sent = vi.mocked(sendNotifications);

const secretKey = vi.hoisted(() => ({ used: 0 }));
vi.mock("@/lib/supabase/admin", async () => {
  const { fake } = await import("../support/fake-supabase");
  return {
    createAdminClient: () => {
      secretKey.used += 1;
      return fake().client;
    },
  };
});

beforeEach(() => {
  secretKey.used = 0;
  sent.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("markMixViewed", () => {
  it("sends logged-out visitors to log in, writing nothing", async () => {
    signOut();
    expect(await rejection(markMixViewed(ANSWER))).toEqual(expect.objectContaining({ url: "/login" }));
    expect(fake().calls).toEqual([]);
  });

  it("records your view of the answer, as you", async () => {
    signIn({ id: SOMEONE_ELSE });
    expect(await markMixViewed(ANSWER)).toEqual({ ok: true });
    expect(insertedInto(fake(), VIEWS)).toEqual([{ answer_id: ANSWER, user_id: SOMEONE_ELSE }]);
  });

  it("is still ok when the view was already recorded", async () => {
    fake().answer(VIEWS, { error: { code: "23505", message: "duplicate key value" } });
    expect(await markMixViewed(ANSWER)).toEqual({ ok: true });
    expect(insertedInto(fake(), VIEWS)).toHaveLength(1);
  });

  it("says not ok, reading and writing nothing, for a value that isn't a UUID", async () => {
    expect(await markMixViewed("not-a-uuid")).toEqual({ ok: false });
    expect(await markMixViewed("")).toEqual({ ok: false });
    expect(fake().calls).toEqual([]);
  });

  it("says not ok on any other error", async () => {
    fake().answer(VIEWS, { error: { code: "XX000", message: "the database is down" } });
    expect(await markMixViewed(ANSWER)).toEqual({ ok: false });
    expect(insertedInto(fake(), VIEWS)).toHaveLength(1);
  });

  it("never refreshes the page", async () => {
    expect(await markMixViewed(ANSWER)).toEqual({ ok: true });
    expect(nextState.refreshes).toBe(0);
  });
});

describe("postMixComment", () => {
  it("sends logged-out visitors to log in, writing nothing", async () => {
    signOut();
    expect(await rejection(postMixComment(ANSWER, "Lovely"))).toEqual(expect.objectContaining({ url: "/login" }));
    expect(fake().calls).toEqual([]);
  });

  it("saves the comment as you (never as anyone the browser names), refreshes and returns no error", async () => {
    signIn({ id: SOMEONE_ELSE });
    expect(await postMixComment(ANSWER, "Lovely choice")).toEqual({});
    expect(insertedInto(fake(), COMMENTS)).toEqual([{ answer_id: ANSWER, user_id: SOMEONE_ELSE, body: "Lovely choice" }]);
    expect(nextState.refreshes).toBe(1);
  });

  it("removes leading and trailing spaces and turns runs of blank lines into one", async () => {
    expect(await postMixComment(ANSWER, "  Line one\n\n\n\n\nLine two\nLine three  \n ")).toEqual({});
    expect(insertedInto(fake(), COMMENTS)).toEqual([
      { answer_id: ANSWER, user_id: testUser.id, body: "Line one\n\nLine two\nLine three" },
    ]);
  });

  it("refuses something that isn't a UUID, before writing anything", async () => {
    expect(await postMixComment("nope", "Lovely")).toEqual({ error: "Something went wrong. Please refresh the page." });
    expect(fake().calls).toEqual([]);
    expect(nextState.refreshes).toBe(0);
  });

  it("refuses an empty comment, or only spaces, before writing anything", async () => {
    expect(await postMixComment(ANSWER, "")).toEqual({ error: "Write something or choose a GIF." });
    expect(await postMixComment(ANSWER, "  \n  \t ")).toEqual({ error: "Write something or choose a GIF." });
    expect(fake().calls).toEqual([]);
  });

  it("saves a comment of exactly 500 characters, and refuses 501 before writing anything", async () => {
    const limit = "a".repeat(500);
    expect(await postMixComment(ANSWER, limit)).toEqual({});
    expect(insertedInto(fake(), COMMENTS)).toEqual([{ answer_id: ANSWER, user_id: testUser.id, body: limit }]);

    const calls = fake().calls.length;
    expect(await postMixComment(ANSWER, "a".repeat(501))).toEqual({
      error: "Please keep comments to 500 characters or fewer.",
    });
    expect(fake().calls).toHaveLength(calls);
  });

  it("counts an emoji as one character", async () => {
    const emoji = "🎵".repeat(500);
    expect(await postMixComment(ANSWER, emoji)).toEqual({});
    expect(insertedInto(fake(), COMMENTS)).toEqual([{ answer_id: ANSWER, user_id: testUser.id, body: emoji }]);
    expect(await postMixComment(ANSWER, "🎵".repeat(501))).toEqual({
      error: "Please keep comments to 500 characters or fewer.",
    });
  });

  it("counts the length after tidying, not before", async () => {
    expect(await postMixComment(ANSWER, `   ${"a".repeat(500)}   `)).toEqual({});
  });

  it("says \"You can’t comment on this answer.\" when the rules refuse it, and doesn't refresh", async () => {
    fake().answer(COMMENTS, { error: { code: "42501", message: "row-level security" } });
    expect(await postMixComment(ANSWER, "Lovely")).toEqual({ error: "You can’t comment on this answer." });
    expect(insertedInto(fake(), COMMENTS)).toHaveLength(1);
    expect(nextState.refreshes).toBe(0);
  });

  it("says \"We couldn’t post your comment. Please try again.\" on any other error, and doesn't refresh", async () => {
    fake().answer(COMMENTS, { error: { code: "XX000", message: "the database is down" } });
    expect(await postMixComment(ANSWER, "Lovely")).toEqual({ error: "We couldn’t post your comment. Please try again." });
    expect(insertedInto(fake(), COMMENTS)).toHaveLength(1);
    expect(nextState.refreshes).toBe(0);
  });

  it("never sends a notification, however it goes", async () => {
    await postMixComment(ANSWER, "Lovely");
    fake().answer(COMMENTS, { error: { code: "42501", message: "refused" } });
    await postMixComment(ANSWER, "Lovely again");
    expect(fake().callsFor(COMMENTS).filter((call) => call.method === "insert")).toHaveLength(2);
    expect(sent).not.toHaveBeenCalled();
    expect(nextState.afterCallbacks).toEqual([]);
    expect(secretKey.used).toBe(0);
  });
});
