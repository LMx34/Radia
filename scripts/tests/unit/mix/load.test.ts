// Loading the Midweek Mix for the pop-out (loadMix in src/features/mix/load.ts),
// as the signed-in person: the current prompt, then your answer to it.
// "error" if either fails (never "empty", so a failure never looks like "no
// prompt yet"); "empty" if no prompt has opened (and then nothing else is
// read); otherwise "ready" (what that holds is in see-first-load.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadMix } from "@/features/mix/load";
import { fake } from "../support/fake-supabase";
import { signIn, signOut } from "../support/user";
import { filtersOn } from "../lib/db/helpers";
import { answerLikeSupabase, answerRow, PROMPT, rejection, WEDNESDAY_NOON } from "./answer-kit";

const PROMPTS = "table:mix_prompts";
const ANSWERS = "table:mix_answers";
const FAILURE = { code: "XX000", message: "the database is down" };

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

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WEDNESDAY_NOON);
  vi.spyOn(console, "error").mockImplementation(() => {});
  secretKey.used = 0;
  answerLikeSupabase(fake());
  // Unless a test says otherwise: the prompt and your answer.
  fake().answer(PROMPTS, { data: [PROMPT] });
  fake().answer(ANSWERS, { data: [answerRow()] });
});

afterEach(() => {
  vi.useRealTimers();
});

// The keys of everything that was read.
const readKeys = () => new Set(fake().calls.map((call) => call.key));

describe("loadMix", () => {
  it("sends logged-out visitors to log in", async () => {
    signOut();
    expect(await rejection(loadMix())).toEqual(expect.objectContaining({ url: "/login" }));
  });

  it("reads only your own answer to the current prompt", async () => {
    signIn({ id: "22222222-2222-4222-8222-222222222222" });
    expect(await loadMix()).toMatchObject({ status: "ready" });
    expect(filtersOn(fake(), ANSWERS)).toEqual({ prompt_id: PROMPT.id, user_id: "22222222-2222-4222-8222-222222222222" });
  });

  it("reads as the signed-in person, never with the server's secret key", async () => {
    expect(await loadMix()).toMatchObject({ status: "ready" });
    expect(fake().wasCalled(PROMPTS)).toBe(true);
    expect(secretKey.used).toBe(0);
  });

  it("is \"empty\" when no prompt has opened yet, and then reads nothing else", async () => {
    fake().answer(PROMPTS, { data: [] });
    expect(await loadMix()).toEqual({ status: "empty" });
    expect(readKeys()).toEqual(new Set([PROMPTS]));
  });

  it("is \"error\", never \"empty\", when the prompt can't be loaded", async () => {
    fake().answer(PROMPTS, { error: FAILURE });
    expect(await loadMix()).toEqual({ status: "error" });
  });

  it("is \"error\" when your answer can't be loaded", async () => {
    fake().answer(ANSWERS, { error: FAILURE });
    expect(await loadMix()).toEqual({ status: "error" });
  });
});
