// sendFeedback (src/features/feedback/actions.ts): checks the answers, then
// saves them through send_feedback() as the logged-in person.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendFeedback } from "@/features/feedback/actions";
import type { FeedbackAnswers } from "@/features/feedback/rules";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";
import { BLANK, FULL } from "./questions";

// The secret-key client must never be used here: count any use of it.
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

const SEND = "rpc:send_feedback";
const PROBLEM = { error: expect.stringMatching(/\S/) };

// What send_feedback() was given, with an unanswered question as null (left
// out, null and empty text all mean the same to it).
function sent() {
  const calls = fake().callsFor(SEND);
  return calls.map(({ args }) => {
    const given = (args[0] ?? {}) as Record<string, unknown>;
    return Object.fromEntries(
      ["p_enjoyment", "p_ease", "p_recommend", "p_improvement", "p_problem"].map((name) => [name, given[name] === "" ? null : (given[name] ?? null)]),
    );
  });
}

let logged: ReturnType<typeof vi.spyOn>[];
beforeEach(() => {
  secretKey.used = 0;
  logged = (["error", "warn", "info", "log"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
});

describe("sending feedback", () => {
  it("saves every answer, with the text trimmed, and gives back no error", async () => {
    const result = await sendFeedback({ ...FULL, improvement: "  More songs\nplease \n" });
    expect(sent()).toEqual([
      { p_enjoyment: 4, p_ease: 5, p_recommend: 9, p_improvement: "More songs\nplease", p_problem: FULL.problem },
    ]);
    expect(result).toEqual({});
  });

  it("saves only what was answered, 0 included", async () => {
    const result = await sendFeedback({ ...BLANK, recommend: 0, problem: "  " });
    expect(sent()).toEqual([{ p_enjoyment: null, p_ease: null, p_recommend: 0, p_improvement: null, p_problem: null }]);
    expect(result).toEqual({});
  });

  it("uses the logged-in person's own client, never the secret key", async () => {
    await sendFeedback(FULL);
    expect(fake().callsFor(SEND)).toHaveLength(1);
    expect(secretKey.used).toBe(0);
  });

  it("sends a logged-out visitor to the login page, saving nothing", async () => {
    signOut();
    expect(await sendFeedback(FULL).catch((thrown: unknown) => thrown)).toMatchObject({ url: "/login" });
    expect(fake().wasCalled(SEND)).toBe(false);
  });
});

describe("feedback that can't be sent", () => {
  it.each<[string, unknown]>([
    ["a blank survey", BLANK],
    ["one with only spaces", { ...BLANK, improvement: "  \n " }],
    ["a rating off its scale", { ...FULL, ease: 6 }],
    ["a rating sent as text", { ...FULL, enjoyment: "4" }],
    ["text over 1,000 characters", { ...FULL, problem: "a".repeat(1001) }],
    ["nothing at all", undefined],
  ])("refuses %s without asking the database", async (_what, answers) => {
    expect(await sendFeedback(answers as FeedbackAnswers)).toEqual(PROBLEM);
    expect(fake().wasCalled(SEND)).toBe(false);
  });

  it("asks someone who has sent 10 in a day to try again tomorrow", async () => {
    fake().answer(SEND, { error: { code: "54000", message: "Too much feedback" } });
    expect(await sendFeedback(FULL)).toEqual({ error: expect.stringMatching(/tomorrow/i) });
  });

  it("gives an error, not about tomorrow, when saving fails for another reason", async () => {
    fake().answer(SEND, { error: { code: "XX000", message: "down" } });
    const result = await sendFeedback(FULL);
    expect(result).toEqual(PROBLEM);
    expect(result.error).not.toMatch(/tomorrow/i);
  });

  it("never writes the feedback's text to the logs, even when saving fails", async () => {
    // Postgres can quote the whole row in an error's details.
    const error = { code: "XX000", message: "down", details: `Failing row contains (${FULL.improvement}, ${FULL.problem}).` };
    fake().answer(SEND, { error });
    expect(await sendFeedback(FULL)).toEqual(PROBLEM);
    const written = JSON.stringify(
      logged.flatMap((spy) => spy.mock.calls),
      (_key, value) => (value instanceof Error ? { ...value, message: value.message, cause: value.cause } : value),
    );
    expect(written).not.toContain(FULL.improvement);
    expect(written).not.toContain(FULL.problem);
  });
});
