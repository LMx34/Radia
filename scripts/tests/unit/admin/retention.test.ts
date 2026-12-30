// The Overview's retention figures, worked out from the database's rows
// (src/features/admin/retention.ts): dropping the empty weeks a chart would
// start with, and turning one row per join week per revealed week into one
// row per join week.
import { describe, expect, it } from "vitest";
import { groupCohorts, trimLeadingEmpty } from "@/features/admin/retention";

const reveal = (day: string) => Date.parse(`${day}T03:00:00.000Z`);
const [NOV_29, DEC_6, DEC_13, DEC_20] = ["2026-11-29", "2026-12-06", "2026-12-13", "2026-12-20"].map(reveal);

describe("trimLeadingEmpty", () => {
  it("drops the weeks with nobody to measure from the start only, keeping later ones as gaps", () => {
    expect(
      trimLeadingEmpty([
        { revealAt: NOV_29, count: 0, outOf: 0 },
        { revealAt: DEC_6, count: 1, outOf: 2 },
        { revealAt: DEC_13, count: 0, outOf: 0 },
        { revealAt: DEC_20, count: 0, outOf: 0 },
      ]),
    ).toEqual([
      { revealAt: DEC_6, count: 1, outOf: 2 },
      { revealAt: DEC_13, count: 0, outOf: 0 },
      { revealAt: DEC_20, count: 0, outOf: 0 },
    ]);
  });

  it("keeps a first week that had people to measure, even when the count is 0", () => {
    const weeks = [
      { revealAt: DEC_13, count: 0, outOf: 3 },
      { revealAt: DEC_20, count: 2, outOf: 3 },
    ];
    expect(trimLeadingEmpty(weeks)).toEqual(weeks);
  });

  it("gives nothing when every week is empty, unlike when the last one isn't", () => {
    const empty = [
      { revealAt: DEC_6, count: 0, outOf: 0 },
      { revealAt: DEC_13, count: 0, outOf: 0 },
    ];
    const last = { revealAt: DEC_20, count: 1, outOf: 1 };
    expect([trimLeadingEmpty(empty), trimLeadingEmpty([...empty, last])]).toEqual([[], [last]]);
  });
});

describe("groupCohorts", () => {
  it("gives one row per join week, newest first with its weeks in order, whatever order the rows come in", () => {
    expect(
      groupCohorts([
        { firstRevealAt: DEC_6, week: 3, accounts: 5, picked: 1 },
        { firstRevealAt: DEC_20, week: 1, accounts: 2, picked: 2 },
        { firstRevealAt: DEC_6, week: 1, accounts: 5, picked: 4 },
        { firstRevealAt: DEC_13, week: 2, accounts: 3, picked: 0 },
        { firstRevealAt: DEC_6, week: 2, accounts: 5, picked: 0 },
        { firstRevealAt: DEC_13, week: 1, accounts: 3, picked: 3 },
      ]),
    ).toEqual([
      { firstRevealAt: DEC_20, accounts: 2, picked: [2] },
      { firstRevealAt: DEC_13, accounts: 3, picked: [3, 0] },
      { firstRevealAt: DEC_6, accounts: 5, picked: [4, 0, 1] },
    ]);
  });
});
