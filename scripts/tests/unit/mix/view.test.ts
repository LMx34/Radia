// Which view the Midweek Mix pop-out shows (mixView in
// src/features/mix/view.ts): "empty" with no prompt; otherwise "answered" if
// you've answered (open or closed); otherwise "answer" while the mix is open
// (as mixState decides) and "missed" when it's closed.
import { describe, expect, it } from "vitest";
import { mixView } from "@/features/mix/view";
import { brisbane, SATURDAY_MORNING, PROMPT, stored, WEDNESDAY_NOON } from "./answer-kit";

const OPENS = Date.parse(PROMPT.opens_at!);
const CLOSES = Date.parse(PROMPT.closes_at!);

describe("each view", () => {
  it("is \"empty\" when no prompt has opened yet, whether or not you've answered", () => {
    expect(mixView(null, false, WEDNESDAY_NOON)).toBe("empty");
    expect(mixView(null, true, WEDNESDAY_NOON)).toBe("empty");
    expect(mixView(null, false, SATURDAY_MORNING)).toBe("empty");
  });

  it("is \"answer\" while it's open and you haven't answered", () => {
    expect(mixView(PROMPT, false, WEDNESDAY_NOON)).toBe("answer");
  });

  it("is \"answered\" once you've answered, while it's open", () => {
    expect(mixView(PROMPT, true, WEDNESDAY_NOON)).toBe("answered");
  });

  it("is still \"answered\" after it has closed", () => {
    expect(mixView(PROMPT, true, SATURDAY_MORNING)).toBe("answered");
  });

  it("is \"missed\" once it has closed and you didn't answer", () => {
    expect(mixView(PROMPT, false, SATURDAY_MORNING)).toBe("missed");
  });
});

describe("the boundaries", () => {
  it("is \"answer\" at exactly opens_at", () => {
    expect(mixView(PROMPT, false, OPENS)).toBe("answer");
  });

  it("is still \"answer\" a millisecond before closes_at", () => {
    expect(mixView(PROMPT, false, CLOSES - 1)).toBe("answer");
  });

  it("is \"missed\" at exactly closes_at, so there's no answering then", () => {
    expect(mixView(PROMPT, false, CLOSES)).toBe("missed");
  });

  it("is \"answered\" at exactly closes_at if you've answered", () => {
    expect(mixView(PROMPT, true, CLOSES)).toBe("answered");
  });

  it("isn't \"answer\" a millisecond before opens_at, as the mix isn't open yet", () => {
    expect(mixView(PROMPT, false, OPENS - 1)).toBe("missed");
  });

  it("isn't \"answer\" for a prompt missing either time, as it isn't open", () => {
    expect(mixView({ opens_at: null, closes_at: PROMPT.closes_at }, false, WEDNESDAY_NOON)).toBe("missed");
    expect(mixView({ opens_at: PROMPT.opens_at, closes_at: null }, false, WEDNESDAY_NOON)).toBe("missed");
  });
});

describe("a test prompt, with its own times", () => {
  const saturdayTest = { opens_at: stored("2026-12-19T15:00:00"), closes_at: stored("2026-12-19T15:10:00") };

  it("is \"answer\" while it's open, on any day", () => {
    expect(mixView(saturdayTest, false, brisbane("2026-12-19T15:05:00"))).toBe("answer");
  });

  it("is \"missed\" from its own closing time", () => {
    expect(mixView(saturdayTest, false, brisbane("2026-12-19T15:10:00"))).toBe("missed");
  });
});
