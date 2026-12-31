// checkFeedback (src/features/feedback/rules.ts): which survey answers can be
// sent. Every question is optional but at least one must be answered, ratings
// are whole numbers on their own scale, and text is trimmed and at most 1,000
// characters.
import { describe, expect, it } from "vitest";
import { checkFeedback, MAX_FEEDBACK_LENGTH, type FeedbackAnswers } from "@/features/feedback/rules";
import { BLANK, FULL } from "./questions";

const accepted = (answers: Partial<FeedbackAnswers>) => ({ ok: true, answers: { ...BLANK, ...answers } });
const REFUSED = { ok: false, error: expect.stringMatching(/\S/) };
const check = (changes: Record<string, unknown>) => checkFeedback({ ...BLANK, ...changes });

describe("answers that can be sent", () => {
  it("accepts a survey with every question answered", () => {
    expect(checkFeedback(FULL)).toEqual({ ok: true, answers: FULL });
  });

  it.each<[keyof FeedbackAnswers, number | string]>([
    ["enjoyment", 3],
    ["ease", 2],
    ["recommend", 7],
    ["improvement", "More colours"],
    ["problem", "It logged me out"],
  ])("accepts a survey with only %s answered", (question, answer) => {
    expect(check({ [question]: answer })).toEqual(accepted({ [question]: answer }));
  });

  it("accepts both ends of each scale", () => {
    expect(check({ enjoyment: 1, ease: 1, recommend: 0 })).toEqual(accepted({ enjoyment: 1, ease: 1, recommend: 0 }));
    expect(check({ enjoyment: 5, ease: 5, recommend: 10 })).toEqual(accepted({ enjoyment: 5, ease: 5, recommend: 10 }));
  });

  it("counts 0 for inviting a friend as an answer, even on its own", () => {
    expect(check({ recommend: 0 })).toEqual(accepted({ recommend: 0 }));
  });

  it("trims the text at both ends, keeping the line breaks inside it", () => {
    expect(check({ improvement: " \n  Two things:\n\nmore songs \n", problem: "\tNo  " })).toEqual(
      accepted({ improvement: "Two things:\n\nmore songs", problem: "No" }),
    );
  });

  it("makes text that's only spaces and line breaks empty when something else is answered", () => {
    expect(check({ ease: 4, improvement: "  \n\n ", problem: "\n" })).toEqual(accepted({ ease: 4 }));
  });
});

describe("answers that are refused", () => {
  it("refuses a completely blank survey", () => {
    expect(checkFeedback(BLANK)).toEqual(REFUSED);
  });

  it("refuses a survey with nothing but spaces and line breaks", () => {
    expect(check({ improvement: "   ", problem: " \n\n " })).toEqual(REFUSED);
  });

  it.each([
    ["enjoyment", [0, 6, -1]],
    ["ease", [0, 6, -1]],
    ["recommend", [-1, 11]],
  ])("refuses a rating for %s that's off its scale", (question, ratings) => {
    for (const rating of ratings) expect(check({ [question]: rating }), String(rating)).toEqual(REFUSED);
  });

  it.each(["enjoyment", "ease", "recommend"])("refuses a fraction, text or anything else that isn't a whole number for %s", (question) => {
    for (const rating of [3.5, 4.0001, "4", "", NaN, Infinity, true, [4], {}]) {
      expect(check({ [question]: rating, improvement: "More songs" }), String(rating)).toEqual(REFUSED);
    }
  });

  it("refuses text answers that aren't text", () => {
    for (const text of [42, true, ["More songs"], { text: "More songs" }]) {
      expect(check({ enjoyment: 4, improvement: text }), `improvement: ${JSON.stringify(text)}`).toEqual(REFUSED);
      expect(check({ enjoyment: 4, problem: text }), `problem: ${JSON.stringify(text)}`).toEqual(REFUSED);
    }
  });

  it("refuses anything that isn't a survey, without throwing", () => {
    for (const input of [undefined, null, "Great app", 5, true, [], [4, 5, 9], {}, () => FULL]) {
      expect(checkFeedback(input), String(input)).toEqual(REFUSED);
    }
  });
});

describe("the length of the text", () => {
  it("allows 1,000 characters", () => {
    expect(MAX_FEEDBACK_LENGTH).toBe(1000);
  });

  it.each(["improvement", "problem"])("accepts exactly 1,000 characters for %s, and refuses 1,001", (question) => {
    expect(check({ [question]: "a".repeat(1000) })).toEqual(accepted({ [question]: "a".repeat(1000) }));
    expect(check({ [question]: "a".repeat(1001) })).toEqual(REFUSED);
  });

  it("counts an emoji as one character", () => {
    expect(check({ improvement: "😀".repeat(1000) })).toEqual(accepted({ improvement: "😀".repeat(1000) }));
    expect(check({ improvement: "😀".repeat(1001) })).toEqual(REFUSED);
  });

  it("counts the text once it's trimmed", () => {
    expect(check({ problem: `  ${"a".repeat(1000)}\n\n` })).toEqual(accepted({ problem: "a".repeat(1000) }));
  });
});
