// Liking a Midweek Mix answer (setMixLike in src/features/mix/actions.ts), as
// the signed-in person: liked true saves a like on mix_likes (answer_id and
// user_id), liked false takes your own like away. `ok` is true when the like
// ends up as wanted (already liked, or unliking something not liked, count),
// and false when the database refuses (your own answer, one you can't see)
// or saving fails, so the heart can go back. Likes aren't notified to anyone.
// The rules themselves (who may like and see what) are checked against the
// test database in scripts/tests/database/rules.mjs.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMixLike } from "@/features/mix/actions";
import { sendNotifications } from "@/features/notifications/server";
import { fake } from "../support/fake-supabase";
import { runAfter } from "../support/next";
import { signOut, testUser } from "../support/user";
import { filtersOn } from "../lib/db/helpers";
import { ANSWER_ID } from "./answer-kit";

const LIKES = "table:mix_likes";

vi.mock("@/features/notifications/server", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/features/notifications/server")>();
  return { ...original, sendNotifications: vi.fn(async () => 1) };
});
const sent = vi.mocked(sendNotifications);

// The server's secret key must never be used here: count any use of it.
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

// The rows written to mix_likes, whether with insert() or upsert().
function writtenRows(): unknown[] {
  const rows: unknown[] = [];
  for (const call of fake().callsFor(LIKES)) {
    if (call.method !== "insert" && call.method !== "upsert") continue;
    const given = call.args[0];
    rows.push(...(Array.isArray(given) ? given : [given]));
  }
  return rows;
}

const methods = () => fake().callsFor(LIKES).map((call) => call.method);

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("No network in unit tests"))));
  vi.spyOn(console, "error").mockImplementation(() => {});
  secretKey.used = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("liking (liked: true)", () => {
  it("saves one like on the answer, as the signed-in person", async () => {
    expect(await setMixLike(ANSWER_ID, true)).toEqual({ ok: true });
    expect(writtenRows()).toEqual([{ answer_id: ANSWER_ID, user_id: testUser.id }]);
    expect(methods()).not.toContain("delete");
  });

  it("treats a like that's already there (another tab, a double tap) as done", async () => {
    fake().answer(LIKES, { error: { code: "23505", message: "duplicate key value violates unique constraint" } });
    expect(await setMixLike(ANSWER_ID, true)).toEqual({ ok: true });
  });

  it("says it wasn't saved when the database refuses (your own answer, or one you can't see)", async () => {
    fake().answer(LIKES, { error: { code: "42501", message: "new row violates row-level security policy" } });
    expect(await setMixLike(ANSWER_ID, true)).toEqual({ ok: false });
  });

  it("says it wasn't saved when saving fails for another reason", async () => {
    fake().answer(LIKES, { error: { code: "XX000", message: "the database is down" } });
    expect(await setMixLike(ANSWER_ID, true)).toEqual({ ok: false });
  });

  it("saves with your own login, never the server's secret key", async () => {
    expect(await setMixLike(ANSWER_ID, true)).toEqual({ ok: true });
    expect(secretKey.used).toBe(0);
  });
});

describe("unliking (liked: false)", () => {
  it("takes away your own like on that answer, and saves nothing new", async () => {
    expect(await setMixLike(ANSWER_ID, false)).toEqual({ ok: true });
    expect(methods()).toContain("delete");
    expect(writtenRows()).toEqual([]);
    const filters = filtersOn(fake(), LIKES);
    expect(filters.answer_id).toBe(ANSWER_ID);
    // Only ever your own like: if it names whose, it's yours.
    expect([undefined, testUser.id]).toContain(filters.user_id);
  });

  it("is harmless when there was no like to take away", async () => {
    fake().answer(LIKES, { data: [] });
    expect(await setMixLike(ANSWER_ID, false)).toEqual({ ok: true });
  });

  it("says it wasn't saved when the database refuses or fails", async () => {
    fake().answer(LIKES, { error: { code: "XX000", message: "the database is down" } });
    expect(await setMixLike(ANSWER_ID, false)).toEqual({ ok: false });
  });
});

describe("nobody is told", () => {
  it("sends no notification for a like or an unlike, even after the response", async () => {
    expect(await setMixLike(ANSWER_ID, true)).toEqual({ ok: true });
    expect(await setMixLike(ANSWER_ID, false)).toEqual({ ok: true });
    await runAfter();
    expect(sent).not.toHaveBeenCalled();
    expect(fake().wasCalled("table:push_subscriptions")).toBe(false);
  });
});

describe("logged out", () => {
  it("saves nothing for a logged-out visitor (sent to log in, or told it wasn't saved)", async () => {
    signOut();
    const outcome = await setMixLike(ANSWER_ID, true).then(
      (result) => ({ result }),
      (error: unknown) => ({ error }),
    );
    if ("error" in outcome) expect(outcome.error).toEqual(expect.objectContaining({ url: "/login" }));
    else expect(outcome.result).toEqual({ ok: false });
    expect(fake().wasCalled(LIKES)).toBe(false);
  });
});
