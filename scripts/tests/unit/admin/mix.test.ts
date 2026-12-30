// The admin centre's Midweek Mix page, its pure part (src/features/admin/mix.ts):
// - parseMixPromptFilter: the ?prompt= in the address, "all" unless it's
//   exactly one known prompt id;
// - mixRates: submission (answers ÷ eligible), open (opened ÷ eligible),
//   completion (answers ÷ opened) and openers who viewed (viewers who opened
//   ÷ opened), as whole-number percentages, null when the denominator is 0
//   or the numerator isn't tracked;
// - cumulativeTimeline: the hourly opens and answers as running totals, with
//   the gap between them;
// - describeMixPrompt: the dropdown's label, "Tue 15 Dec · <prompt>", the
//   prompt cut to 60 characters with "…".
import { describe, expect, it } from "vitest";
import { cumulativeTimeline, describeMixPrompt, mixRates, parseMixPromptFilter, type MixPromptFigures } from "@/features/admin/mix";

const IDS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
];

describe("parseMixPromptFilter", () => {
  it("gives the prompt's id when it's one of the prompts", () => {
    expect(parseMixPromptFilter(IDS[1], IDS)).toBe(IDS[1]);
    expect(parseMixPromptFilter(IDS[0], IDS)).toBe(IDS[0]);
  });

  it("is \"all\" when there's no ?prompt= at all", () => {
    expect(parseMixPromptFilter(undefined, IDS)).toBe("all");
  });

  it("is \"all\" for an id that isn't a prompt, an empty value or \"all\" itself", () => {
    expect(parseMixPromptFilter("44444444-4444-4444-8444-444444444444", IDS)).toBe("all");
    expect(parseMixPromptFilter("not-an-id", IDS)).toBe("all");
    expect(parseMixPromptFilter("", IDS)).toBe("all");
    expect(parseMixPromptFilter("all", IDS)).toBe("all");
  });

  it("is \"all\" when ?prompt= is given more than once, even with known ids", () => {
    expect(parseMixPromptFilter([IDS[0], IDS[1]], IDS)).toBe("all");
    expect(parseMixPromptFilter([IDS[0], IDS[0]], IDS)).toBe("all");
  });

  it("is \"all\" for any value when there are no prompts yet", () => {
    expect(parseMixPromptFilter(IDS[0], [])).toBe("all");
    expect(parseMixPromptFilter(undefined, [])).toBe("all");
  });

  it("treats an id with spaces round it as unknown", () => {
    expect(parseMixPromptFilter(` ${IDS[2]} `, IDS)).toBe("all");
    expect(parseMixPromptFilter(IDS[2], IDS)).toBe(IDS[2]);
  });
});

const figures = (changes: Partial<MixPromptFigures> = {}): MixPromptFigures => ({
  id: IDS[0],
  opensOn: "2026-12-15",
  prompt: "A song for a long drive",
  opensAt: "2026-12-14T14:00:00.000Z",
  closesAt: "2026-12-17T13:59:59.000Z",
  tracking: "full",
  eligible: 45,
  answers: 13,
  opened: 21,
  viewersWhoOpened: 15,
  views: 30,
  listens: 12,
  comments: 9,
  commenters: 5,
  spotifyOpens: 4,
  answersByDay: [6, 4, 2, 1],
  answersFinal6h: 2,
  avgViewsPerAnswer: 2.31,
  avgReachPercent: 47.5,
  ...changes,
});

describe("mixRates", () => {
  it("gives each rate as a whole-number percentage", () => {
    // 13/45 = 28.9% → 29; 21/45 = 46.7% → 47; 13/21 = 61.9% → 62; 15/21 = 71.4% → 71.
    expect(mixRates(figures())).toEqual({ submission: 29, open: 47, completion: 62, openersWhoViewed: 71 });
  });

  it("rounds to the nearest whole number, down as well as up", () => {
    // 1/3 = 33.3% → 33; 2/3 = 66.7% → 67; 1/2 = 50%; 0/2 = 0%.
    expect(mixRates(figures({ eligible: 3, answers: 1, opened: 2, viewersWhoOpened: 0 }))).toEqual({
      submission: 33,
      open: 67,
      completion: 50,
      openersWhoViewed: 0,
    });
  });

  it("gives 100% when everyone eligible answered", () => {
    expect(mixRates(figures({ eligible: 7, answers: 7, opened: 7, viewersWhoOpened: 7 }))).toEqual({
      submission: 100,
      open: 100,
      completion: 100,
      openersWhoViewed: 100,
    });
  });

  it("gives null for every rate when nobody was eligible and nobody opened", () => {
    expect(mixRates(figures({ eligible: 0, answers: 0, opened: 0, viewersWhoOpened: 0 }))).toEqual({
      submission: null,
      open: null,
      completion: null,
      openersWhoViewed: null,
    });
  });

  it("gives null for completion and openers who viewed when nobody opened, but 0% for the rest", () => {
    expect(mixRates(figures({ eligible: 12, answers: 0, opened: 0, viewersWhoOpened: 0 }))).toEqual({
      submission: 0,
      open: 0,
      completion: null,
      openersWhoViewed: null,
    });
  });

  it("gives null for the rates that need opens when the prompt wasn't tracked, keeping the submission rate", () => {
    expect(
      mixRates(figures({ tracking: "none", eligible: 20, answers: 5, opened: null, viewersWhoOpened: null, listens: null, spotifyOpens: null })),
    ).toEqual({ submission: 25, open: null, completion: null, openersWhoViewed: null });
  });

  it("works out a partly tracked prompt's rates from what was recorded", () => {
    expect(mixRates(figures({ tracking: "partial", eligible: 10, answers: 4, opened: 5, viewersWhoOpened: 1 }))).toEqual({
      submission: 40,
      open: 50,
      completion: 80,
      openersWhoViewed: 20,
    });
  });
});

describe("cumulativeTimeline", () => {
  it("turns each hour's opens and answers into running totals, with the gap between them", () => {
    const hours = [
      { hour: "2026-12-14T14:00:00.000Z", opens: 2, answers: 0 },
      { hour: "2026-12-14T15:00:00.000Z", opens: 0, answers: 1 },
      { hour: "2026-12-14T16:00:00.000Z", opens: 3, answers: 2 },
      { hour: "2026-12-14T17:00:00.000Z", opens: 0, answers: 0 },
      { hour: "2026-12-14T18:00:00.000Z", opens: 1, answers: 2 },
    ];
    expect(cumulativeTimeline(hours)).toEqual([
      { hour: "2026-12-14T14:00:00.000Z", opened: 2, answered: 0, openedNotAnswered: 2 },
      { hour: "2026-12-14T15:00:00.000Z", opened: 2, answered: 1, openedNotAnswered: 1 },
      { hour: "2026-12-14T16:00:00.000Z", opened: 5, answered: 3, openedNotAnswered: 2 },
      { hour: "2026-12-14T17:00:00.000Z", opened: 5, answered: 3, openedNotAnswered: 2 },
      { hour: "2026-12-14T18:00:00.000Z", opened: 6, answered: 5, openedNotAnswered: 1 },
    ]);
  });

  it("keeps every hour, in the order given, zeros included, and nothing for no hours", () => {
    const hours = Array.from({ length: 72 }, (_, index) => ({
      hour: new Date(Date.parse("2026-12-14T14:00:00.000Z") + index * 3_600_000).toISOString(),
      opens: index === 70 ? 1 : 0,
      answers: index === 71 ? 1 : 0,
    }));
    const result = cumulativeTimeline(hours);
    expect(result.map((row) => row.hour)).toEqual(hours.map((row) => row.hour));
    expect(result.at(-3)).toEqual({ hour: hours[69].hour, opened: 0, answered: 0, openedNotAnswered: 0 });
    expect(result.at(-1)).toEqual({ hour: hours[71].hour, opened: 1, answered: 1, openedNotAnswered: 0 });
    expect(cumulativeTimeline([])).toEqual([]);
  });

  it("leaves what it was given unchanged", () => {
    const hours = [{ hour: "2026-12-14T14:00:00.000Z", opens: 1, answers: 1 }];
    const copy = JSON.parse(JSON.stringify(hours));
    expect(cumulativeTimeline(hours)).toEqual([{ hour: "2026-12-14T14:00:00.000Z", opened: 1, answered: 1, openedNotAnswered: 0 }]);
    expect(hours).toEqual(copy);
  });
});

describe("describeMixPrompt", () => {
  it("names the prompt by its Tuesday's date and its text", () => {
    expect(describeMixPrompt({ opensOn: "2026-12-15", prompt: "A song for a long drive" })).toBe("Tue 15 Dec · A song for a long drive");
  });

  it("uses the prompt's own date (a single-digit day, another month)", () => {
    expect(describeMixPrompt({ opensOn: "2027-01-05", prompt: "Your summer anthem" })).toBe("Tue 5 Jan · Your summer anthem");
  });

  it("shows a prompt of exactly 60 characters in full", () => {
    const exactly = "A song that sounds like the first warm evening of summer".padEnd(60, "!");
    if (exactly.length !== 60) throw new Error("Test set-up: the prompt should be 60 characters.");
    expect(describeMixPrompt({ opensOn: "2026-12-15", prompt: exactly })).toBe(`Tue 15 Dec · ${exactly}`);
  });

  it("cuts a longer prompt to 60 characters, ending in \"…\"", () => {
    const long = "Pick the song you would play to a stranger to explain who you are, in one go, no skips";
    const label = describeMixPrompt({ opensOn: "2026-12-15", prompt: long });
    expect(label.startsWith("Tue 15 Dec · ")).toBe(true);
    const shown = label.slice("Tue 15 Dec · ".length);
    expect(shown.endsWith("…")).toBe(true);
    // At most 60 characters of the prompt, then the ellipsis.
    expect(shown.length).toBeLessThanOrEqual(61);
    expect(shown.length).toBeGreaterThanOrEqual(50);
    expect(long.startsWith(shown.slice(0, -1).trimEnd())).toBe(true);
  });
});
