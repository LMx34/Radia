// Loading the Feed's story bar (loadStoryBar in src/features/mix/load-bar.ts),
// as the signed-in person: the current prompt, whether you've answered, and
// your people who have answered, each with their answer and whether you've
// viewed it. "hidden" with no prompt, or when anything can't be read. (While
// it's open and you haven't answered: see-first-load.test.ts.)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadStoryBar } from "@/features/mix/load-bar";
import { fake } from "../support/fake-supabase";
import { signOut, testUser } from "../support/user";
import { answerLikeSupabase, SATURDAY_MORNING, PROMPT, rejection, WEDNESDAY_NOON } from "./answer-kit";
import { answerWithAuthor } from "./rack-kit";

const PROMPTS = "table:mix_prompts";
const ANSWERS = "table:mix_answers";
const VIEWS = "table:mix_views";
const ANSWERERS = "rpc:mix_answerers";
const FAILURE = { code: "XX000", message: "the database is down" };

const SAM = "00000001-0000-4000-8000-000000000001";
const RILEY = "00000002-0000-4000-8000-000000000002";
const A_SAM = "a0000001-0000-4000-8000-000000000001";
const A_YOU = "a0000002-0000-4000-8000-000000000002";
const A_RILEY = "a0000003-0000-4000-8000-000000000003";

const samAnswer = answerWithAuthor(A_SAM, SAM, "Sam", { created_at: "2026-12-16T01:00:00+00:00" });
const yourAnswer = answerWithAuthor(A_YOU, testUser.id, "Test Person", { created_at: "2026-12-16T02:00:00+00:00" });
const rileyAnswer = answerWithAuthor(A_RILEY, RILEY, null, { created_at: "2026-12-16T03:00:00+00:00" });

const PROMPT_PART = { id: PROMPT.id, prompt: PROMPT.prompt, opens_at: PROMPT.opens_at, closes_at: PROMPT.closes_at };
const YOU = { id: testUser.id, name: testUser.displayName, photo: testUser.photo };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WEDNESDAY_NOON);
  vi.spyOn(console, "error").mockImplementation(() => {});
  answerLikeSupabase(fake());
  fake().answer(PROMPTS, { data: [PROMPT] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("loadStoryBar", () => {
  it("sends logged-out visitors to log in", async () => {
    signOut();
    expect(await rejection(loadStoryBar())).toEqual(expect.objectContaining({ url: "/login" }));
  });

  it("is \"hidden\" when no prompt has opened yet", async () => {
    fake().answer(PROMPTS, { data: [] });
    expect(await loadStoryBar()).toEqual({ status: "hidden" });
  });

  it("once you've answered, lists everyone else with their answer and whether you've viewed it, earliest first", async () => {
    fake().answer(ANSWERS, { data: [samAnswer, yourAnswer, rileyAnswer] });
    fake().answer(VIEWS, { data: [{ answer_id: A_RILEY }] });

    expect(await loadStoryBar()).toEqual({
      status: "ready",
      prompt: PROMPT_PART,
      you: { ...YOU, answered: true },
      people: [
        { userId: SAM, name: "Sam", photo: `${SAM}/face.jpg`, answerId: A_SAM, viewed: false },
        // Someone whose profile you can't see.
        { userId: RILEY, name: "Someone", photo: null, answerId: A_RILEY, viewed: true },
      ],
      now: WEDNESDAY_NOON,
    });
    // Only asks about other people's answers, never your own.
    const asked = fake()
      .callsFor(VIEWS)
      .filter((call) => call.method === "in")
      .map((call) => call.args);
    expect(asked).toEqual([["answer_id", [A_SAM, A_RILEY]]]);
    expect(fake().callsFor(ANSWERERS)).toEqual([]);
  });

  it("once it has closed, lists the answers even if you didn't answer", async () => {
    vi.setSystemTime(SATURDAY_MORNING);
    fake().answer(ANSWERS, { data: [samAnswer] });
    fake().answer(VIEWS, { data: [] });

    const bar = await loadStoryBar();
    expect(bar).toMatchObject({
      status: "ready",
      you: { answered: false },
      people: [{ userId: SAM, answerId: A_SAM, viewed: false }],
      now: SATURDAY_MORNING,
    });
    expect(fake().callsFor(ANSWERERS)).toEqual([]);
  });

  it("is \"hidden\" (never an empty bar) when the prompt can't be read", async () => {
    fake().answer(PROMPTS, { error: FAILURE });
    expect(await loadStoryBar()).toEqual({ status: "hidden" });
  });

  it("is \"hidden\" when the answers or the views can't be read", async () => {
    fake().answer(ANSWERS, { error: FAILURE });
    expect(await loadStoryBar()).toEqual({ status: "hidden" });

    fake().answer(ANSWERS, { data: [samAnswer, yourAnswer] });
    fake().answer(VIEWS, { error: FAILURE });
    expect(await loadStoryBar()).toEqual({ status: "hidden" });
  });
});
