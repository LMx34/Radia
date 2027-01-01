// The golden record's rules (src/features/golden-record/rules.ts): when it can
// be changed, when the introduction shows, and the words for counts.
import { describe, expect, it } from "vitest";
import { GOLDEN_RECORD_FROM } from "@/config";
import { canChangeGoldenRecord, goldenRecordsLabel, hiddenGiversLine, shouldShowGoldenIntro } from "@/features/golden-record/rules";

const WEEK = 7 * 24 * 60 * 60 * 1000;
const FIRST = Date.parse("2027-01-03T03:00:00Z"); // Sunday 3 January 2027, 1pm in Brisbane
const BEFORE = FIRST - WEEK; // the 27 December reveal

it("starts at the reveal on Sunday 3 January 2027, 1pm in Brisbane", () => {
  expect(GOLDEN_RECORD_FROM).toBe("2027-01-03T13:00:00+10:00");
  expect(Date.parse(GOLDEN_RECORD_FROM)).toBe(FIRST);
});

describe("whether a post's golden record can be changed", () => {
  it("can be for the latest revealed week, from the first one on", () => {
    expect(canChangeGoldenRecord(FIRST, FIRST)).toBe(true);
    expect(canChangeGoldenRecord(FIRST + 5 * WEEK, FIRST + 5 * WEEK)).toBe(true);
  });

  it("can't be once the next reveal has happened", () => {
    expect([canChangeGoldenRecord(FIRST, FIRST), canChangeGoldenRecord(FIRST, FIRST + WEEK), canChangeGoldenRecord(FIRST, FIRST + 9 * WEEK)]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("can't be before the reveal", () => {
    expect([canChangeGoldenRecord(FIRST + WEEK, FIRST + WEEK), canChangeGoldenRecord(FIRST + WEEK, FIRST)]).toEqual([true, false]);
  });

  it("can't be on the 27 December week's posts, even while it's the latest", () => {
    expect([canChangeGoldenRecord(FIRST, FIRST), canChangeGoldenRecord(BEFORE, BEFORE)]).toEqual([true, false]);
  });
});

describe("whether the introduction shows", () => {
  const show = (changes: Partial<Parameters<typeof shouldShowGoldenIntro>[0]> = {}) =>
    shouldShowGoldenIntro({ preferences: {}, latestReveal: FIRST, othersPosts: 3, ...changes });

  it("shows from the first reveal, and to accounts that open the Feed weeks later", () => {
    expect([show(), show({ latestReveal: FIRST + 10 * WEEK }), show({ othersPosts: 1 })]).toEqual([true, true, true]);
  });

  it("doesn't show before the 3 January reveal", () => {
    expect([show(), show({ latestReveal: BEFORE })]).toEqual([true, false]);
  });

  it("doesn't show to an account that has seen it", () => {
    expect([show(), show({ preferences: { goldenRecordIntro: "seen" } })]).toEqual([true, false]);
  });

  it("still shows when the account's other preferences are set", () => {
    expect(show({ preferences: { notificationsAnswer: "on", onboarding: "done" } })).toBe(true);
  });

  it("waits for a Feed with someone else's song", () => {
    expect([show({ othersPosts: 1 }), show({ othersPosts: 0 })]).toEqual([true, false]);
  });
});

describe("the last line of who gave one", () => {
  it("counts the people you're not connected to", () => {
    expect(hiddenGiversLine(3, 2)).toBe("and 1 person you’re not connected to");
    expect(hiddenGiversLine(5, 3)).toBe("and 2 people you’re not connected to");
    expect(hiddenGiversLine(4, 0)).toBe("and 4 people you’re not connected to");
  });

  it("isn't there when everyone is named", () => {
    expect([hiddenGiversLine(3, 2), hiddenGiversLine(3, 3), hiddenGiversLine(0, 0)]).toEqual([
      "and 1 person you’re not connected to",
      null,
      null,
    ]);
  });
});

it("says how many golden records for screen readers, and nothing for none", () => {
  expect([0, 1, 2, 3].map(goldenRecordsLabel)).toEqual(["", "1 golden record", "2 golden records", "3 golden records"]);
});
