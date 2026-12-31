// Loading the Midweek Mix now that you see it before you answer:
// - loadStoryBar (src/features/mix/load-bar.ts) gives everyone's answer ID
//   and whether you've viewed it, whether or not you've answered;
// - loadMix (src/features/mix/load.ts) is the prompt, your answer and the
//   clock, with no list of who has answered.
// Neither calls the mix_answerers database function any more. Logged-out
// visitors, no prompt and errors are in load-bar.test.ts and load.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadMix } from "@/features/mix/load";
import { loadStoryBar } from "@/features/mix/load-bar";
import { fake } from "../support/fake-supabase";
import { testUser } from "../support/user";
import { answerLikeSupabase, answerRow, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
import { answerWithAuthor } from "./rack-kit";

const PROMPTS = "table:mix_prompts";
const ANSWERS = "table:mix_answers";
const VIEWS = "table:mix_views";
const ANSWERERS = "rpc:mix_answerers";
const FAILURE = { code: "XX000", message: "the database is down" };

const SAM = "00000001-0000-4000-8000-000000000001";
const RILEY = "00000002-0000-4000-8000-000000000002";
const A_SAM = "a0000001-0000-4000-8000-000000000001";
const A_RILEY = "a0000003-0000-4000-8000-000000000003";
const samAnswer = answerWithAuthor(A_SAM, SAM, "Sam", { created_at: "2026-12-16T01:00:00+00:00" });
const rileyAnswer = answerWithAuthor(A_RILEY, RILEY, "Riley", { created_at: "2026-12-16T03:00:00+00:00" });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WEDNESDAY_NOON);
  vi.spyOn(console, "error").mockImplementation(() => {});
  answerLikeSupabase(fake());
  fake().answer(PROMPTS, { data: [PROMPT] });
  // Anything that still asked who has answered would fail.
  fake().answer(ANSWERERS, { error: FAILURE });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("loadStoryBar, while it's open and you haven't answered", () => {
  it("lists everyone who has answered with their answer and whether you've viewed it, earliest first", async () => {
    fake().answer(ANSWERS, { data: [samAnswer, rileyAnswer] });
    fake().answer(VIEWS, { data: [{ answer_id: A_SAM }] });

    expect(await loadStoryBar()).toEqual({
      status: "ready",
      prompt: { id: PROMPT.id, prompt: PROMPT.prompt, opens_at: PROMPT.opens_at, closes_at: PROMPT.closes_at },
      you: { id: testUser.id, name: testUser.displayName, photo: testUser.photo, answered: false },
      people: [
        { userId: SAM, name: "Sam", photo: `${SAM}/face.jpg`, answerId: A_SAM, viewed: true },
        { userId: RILEY, name: "Riley", photo: `${RILEY}/face.jpg`, answerId: A_RILEY, viewed: false },
      ],
      now: WEDNESDAY_NOON,
    });
    expect(fake().callsFor(ANSWERERS)).toEqual([]);
  });

  it("is ready with nobody on it when none of your people has answered, without asking mix_answerers", async () => {
    fake().answer(ANSWERS, { data: [] });

    expect(await loadStoryBar()).toMatchObject({ status: "ready", you: { answered: false }, people: [] });
    expect(fake().callsFor(ANSWERERS)).toEqual([]);
  });
});

describe("loadMix", () => {
  it("is ready with the prompt, your answer and the server's clock, and nothing about who else has answered", async () => {
    fake().answer(ANSWERS, { data: [answerRow()] });

    const mix = await loadMix();
    expect(mix).toEqual({ status: "ready", prompt: PROMPT, answer: answerRow(), now: WEDNESDAY_NOON });
    expect(mix).not.toHaveProperty("answerers");
  });

  it("is ready with no answer when you haven't answered, and nothing about who has", async () => {
    fake().answer(ANSWERS, { data: [] });

    const mix = await loadMix();
    expect(mix).toEqual({ status: "ready", prompt: PROMPT, answer: null, now: WEDNESDAY_NOON });
    expect(mix).not.toHaveProperty("answerers");
  });

  it("never calls mix_answerers", async () => {
    fake().answer(ANSWERS, { data: [answerRow()] });

    await loadMix();
    expect(fake().wasCalled(PROMPTS)).toBe(true);
    expect(fake().callsFor(ANSWERERS)).toEqual([]);
  });
});
