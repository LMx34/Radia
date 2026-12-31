// The survey (src/features/feedback/survey.tsx): its five questions, choosing
// and clearing numbers, typing, and when it can be sent.
import { createElement, type ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Survey } from "@/features/feedback/survey";
import { resetHooks } from "../posts/hooks-kit";
import { BLANK, EASE, ENJOYMENT, FULL, IMPROVEMENT, PROBLEM, QUESTIONS, RECOMMEND } from "./questions";
import { screen } from "./screen";

vi.mock("react", async (original) => (await import("../posts/hooks-kit")).withTestHooks(await original()));

const SEND = "Send feedback";
const onChange = vi.fn();
const onSend = vi.fn();
const draw = (props: Partial<ComponentProps<typeof Survey>> = {}) =>
  screen(createElement(Survey, { answers: BLANK, onChange, onSend, sending: false, ...props }));

beforeEach(() => {
  resetHooks();
  onChange.mockReset();
  onSend.mockReset();
});

describe("the questions", () => {
  it("asks the five questions in order, each named for screen readers", () => {
    expect(draw().questions()).toEqual(QUESTIONS);
  });

  it("has numbers from 1 to 5, 1 to 5 and 0 to 10", () => {
    const view = draw();
    expect(view.numbers(ENJOYMENT)).toEqual([1, 2, 3, 4, 5]);
    expect(view.numbers(EASE)).toEqual([1, 2, 3, 4, 5]);
    expect(view.numbers(RECOMMEND)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("says what each end of each scale means, beside its question", () => {
    const text = draw().words();
    const about = (question: string, next: string) => text.slice(text.indexOf(question), text.indexOf(next));
    for (const [question, next, low, high] of [
      [ENJOYMENT, EASE, "Not much", "Love it"],
      [EASE, RECOMMEND, "Confusing", "Very easy"],
      [RECOMMEND, IMPROVEMENT, "Not likely", "Very likely"],
    ] as const) {
      expect(about(question, next), question).toContain(low);
      expect(about(question, next), question).toContain(high);
    }
  });

  it("starts with nothing chosen and nothing typed", () => {
    const view = draw();
    expect([ENJOYMENT, EASE, RECOMMEND].map(view.chosen)).toEqual([[], [], []]);
    expect([IMPROVEMENT, PROBLEM].map(view.typed)).toEqual(["", ""]);
  });

  it("shows the answers it's given", () => {
    const view = draw({ answers: { ...FULL, recommend: 0 } });
    expect([ENJOYMENT, EASE, RECOMMEND].map(view.chosen)).toEqual([[4], [5], [0]]);
    expect([IMPROVEMENT, PROBLEM].map(view.typed)).toEqual([FULL.improvement, FULL.problem]);
  });
});

describe("answering", () => {
  it.each([
    [ENJOYMENT, "enjoyment", 2],
    [EASE, "ease", 1],
    [RECOMMEND, "recommend", 0],
  ])("chooses the number tapped for \"%s\", leaving the other answers alone", (question, key, rating) => {
    draw({ answers: { ...FULL, [key]: null } }).choose(question, rating);
    expect(onChange.mock.calls).toEqual([[{ ...FULL, [key]: rating }]]);
  });

  it("moves the choice when another number is tapped", () => {
    draw({ answers: FULL }).choose(ENJOYMENT, 1);
    expect(onChange.mock.calls).toEqual([[{ ...FULL, enjoyment: 1 }]]);
  });

  it("clears the choice when the chosen number is tapped again, 0 included", () => {
    draw({ answers: FULL }).choose(EASE, 5);
    draw({ answers: { ...FULL, recommend: 0 } }).choose(RECOMMEND, 0);
    expect(onChange.mock.calls).toEqual([[{ ...FULL, ease: null }], [{ ...FULL, recommend: null }]]);
  });

  it("takes what's typed in each text box", () => {
    draw({ answers: FULL }).type(IMPROVEMENT, "More songs");
    draw({ answers: FULL }).type(PROBLEM, "Nothing");
    expect(onChange.mock.calls).toEqual([[{ ...FULL, improvement: "More songs" }], [{ ...FULL, problem: "Nothing" }]]);
  });

  it("leaves room to type 1,000 emoji, which the browser counts as 2,000", () => {
    const view = draw();
    for (const question of [IMPROVEMENT, PROBLEM]) expect(Number(view.limit(question) ?? Infinity), question).toBeGreaterThanOrEqual(2000);
  });
});

describe("sending", () => {
  const disabled = (answers: typeof BLANK) => Boolean(draw({ answers }).button(SEND).props.disabled);

  it("can't be sent until something is answered, and spaces or line breaks don't count", () => {
    expect(disabled(BLANK)).toBe(true);
    expect(disabled({ ...BLANK, improvement: "   ", problem: "\n \n" })).toBe(true);
  });

  it("can be sent with any one question answered, 0 included", () => {
    for (const answer of [{ enjoyment: 1 }, { ease: 3 }, { recommend: 0 }, { improvement: "More songs" }, { problem: "Slow" }]) {
      expect(disabled({ ...BLANK, ...answer }), JSON.stringify(answer)).toBe(false);
    }
  });

  it("sends once when Send feedback is tapped", () => {
    draw({ answers: FULL }).tap(SEND);
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("shows the error it's given, with every answer still there", () => {
    const view = draw({ answers: FULL, error: "We couldn’t send that." });
    expect(view.words()).toContain("We couldn’t send that.");
    expect([ENJOYMENT, EASE, RECOMMEND].map(view.chosen)).toEqual([[4], [5], [9]]);
    expect([IMPROVEMENT, PROBLEM].map(view.typed)).toEqual([FULL.improvement, FULL.problem]);
  });
});
