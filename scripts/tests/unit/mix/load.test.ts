// Loading the Midweek Mix for the pop-out (loadMix in src/features/mix/load.ts),
// as the signed-in person: the current prompt, then your answer to it and who
// among your people has answered it. "error" if any of these fails (never
// "empty", so a failure never looks like "no prompt yet"); "empty" if no
// prompt has opened (and then nothing else is read); otherwise "ready", with
// the server's clock. It reads nobody else's answers.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadMix } from "@/features/mix/load";
import { fake } from "../support/fake-supabase";
import { signIn, signOut } from "../support/user";
import { filtersOn } from "../lib/db/helpers";
import { answerer, answerLikeSupabase, answerRow, PROMPT, rejection, WEDNESDAY_NOON } from "./answer-kit";

const PROMPTS = "table:mix_prompts";
const ANSWERS = "table:mix_answers";
const ANSWERERS = "rpc:mix_answerers";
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

const PEOPLE = [answerer(1, "Sam"), answerer(2, "Alex"), answerer(3, "Riley", false)];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WEDNESDAY_NOON);
  vi.spyOn(console, "error").mockImplementation(() => {});
  secretKey.used = 0;
  answerLikeSupabase(fake());
  // Unless a test says otherwise: the prompt, your answer and three people.
  fake().answer(PROMPTS, { data: [PROMPT] });
  fake().answer(ANSWERS, { data: [answerRow()] });
  fake().answer(ANSWERERS, { data: PEOPLE });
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

  it("is \"ready\" with the prompt, your answer, who has answered and the server's clock", async () => {
    expect(await loadMix()).toEqual({
      status: "ready",
      prompt: PROMPT,
      answer: answerRow(),
      answerers: PEOPLE,
      now: WEDNESDAY_NOON,
    });
  });

  it("is \"ready\" with no answer when you haven't answered", async () => {
    fake().answer(ANSWERS, { data: [] });
    expect(await loadMix()).toEqual({
      status: "ready",
      prompt: PROMPT,
      answer: null,
      answerers: PEOPLE,
      now: WEDNESDAY_NOON,
    });
  });

  it("is \"ready\" with nobody when none of your people has answered", async () => {
    fake().answer(ANSWERS, { data: [] });
    fake().answer(ANSWERERS, { data: [] });
    expect(await loadMix()).toEqual({ status: "ready", prompt: PROMPT, answer: null, answerers: [], now: WEDNESDAY_NOON });
  });

  it("reads only your own answer to the current prompt, and who has answered it", async () => {
    signIn({ id: "22222222-2222-4222-8222-222222222222" });
    expect(await loadMix()).toMatchObject({ status: "ready" });
    expect(filtersOn(fake(), ANSWERS)).toEqual({ prompt_id: PROMPT.id, user_id: "22222222-2222-4222-8222-222222222222" });
    expect(fake().callsFor(ANSWERERS).filter((call) => call.method === "rpc").map((call) => call.args)).toEqual([
      [{ p_prompt_id: PROMPT.id }],
    ]);
  });

  it("reads nothing but the prompt, your answer and mix_answerers (nobody else's answers, songs or captions)", async () => {
    expect(await loadMix()).toMatchObject({ status: "ready" });
    expect(readKeys()).toEqual(new Set([PROMPTS, ANSWERS, ANSWERERS]));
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

  it("is \"error\" when who has answered can't be loaded", async () => {
    fake().answer(ANSWERERS, { error: FAILURE });
    expect(await loadMix()).toEqual({ status: "error" });
  });
});
