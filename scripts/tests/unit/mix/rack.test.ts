// The rack of CDs (src/features/mix/rack.ts), the pure part: answers with the
// same song share one CD; a CD is "mine" (holds your answer), "new" (holds
// someone's answer you haven't viewed) or "viewed"; CDs are ordered mine, then
// new, then the rest, each by their earliest answer; and the words and the
// play queue that go with it.
import { describe, expect, it } from "vitest";
import { buildRack, newCount, playLabel, playQueue, rackCount, stackNames } from "@/features/mix/rack";
import { at, cd, ids, rackAnswer, shape } from "./rack-kit";

describe("buildRack", () => {
  it("puts answers for the same song (same track ID) on one CD, keyed by the track ID", () => {
    const sam = rackAnswer("sam", { trackId: "T1", createdAt: at(1) });
    const riley = rackAnswer("riley", { trackId: "T1", createdAt: at(2) });
    expect(shape(buildRack([sam, riley]))).toEqual([{ key: "T1", state: "new", answers: ["sam", "riley"] }]);
  });

  it("keeps different versions of a song (different track IDs) on separate CDs", () => {
    const original = rackAnswer("a", { trackId: "ORIGINAL", title: "Same Title", createdAt: at(1) });
    const remaster = rackAnswer("b", { trackId: "REMASTER", title: "Same Title", createdAt: at(2) });
    expect(shape(buildRack([original, remaster]))).toEqual([
      { key: "ORIGINAL", state: "new", answers: ["a"] },
      { key: "REMASTER", state: "new", answers: ["b"] },
    ]);
  });

  it("is rose-gold (\"mine\") for a CD holding your answer, whatever else is in it", () => {
    const you = rackAnswer("you", { trackId: "T1", mine: true, createdAt: at(3) });
    const sam = rackAnswer("sam", { trackId: "T1", createdAt: at(1) });
    const alone = rackAnswer("alone", { trackId: "T2", mine: true, createdAt: at(2) });
    expect(buildRack([sam, you]).map((one) => one.state)).toEqual(["mine"]);
    expect(buildRack([alone]).map((one) => one.state)).toEqual(["mine"]);
  });

  it("ignores `viewed` on your own answer (it is never new, and stays \"mine\")", () => {
    const viewedMine = rackAnswer("you", { mine: true, viewed: true });
    const unviewedMine = rackAnswer("you", { mine: true, viewed: false });
    expect(buildRack([viewedMine])).toEqual([{ key: "track-you", state: "mine", answers: [viewedMine] }]);
    expect(buildRack([unviewedMine])).toEqual([{ key: "track-you", state: "mine", answers: [unviewedMine] }]);
  });

  it("is \"new\" for a CD holding any answer from someone else that isn't viewed", () => {
    const seen = rackAnswer("seen", { trackId: "T1", viewed: true, createdAt: at(1) });
    const fresh = rackAnswer("fresh", { trackId: "T1", viewed: false, createdAt: at(2) });
    expect(buildRack([seen, fresh]).map((one) => one.state)).toEqual(["new"]);
    expect(buildRack([rackAnswer("x", { viewed: false })]).map((one) => one.state)).toEqual(["new"]);
  });

  it("is \"viewed\" once every answer on a CD has been viewed", () => {
    const one = rackAnswer("one", { trackId: "T1", viewed: true });
    const two = rackAnswer("two", { trackId: "T1", viewed: true });
    expect(buildRack([one, two]).map((found) => found.state)).toEqual(["viewed"]);
  });

  it("orders the answers within a CD yours first, then earliest first", () => {
    const late = rackAnswer("late", { trackId: "T1", createdAt: at(5) });
    const early = rackAnswer("early", { trackId: "T1", createdAt: at(2) });
    const you = rackAnswer("you", { trackId: "T1", mine: true, createdAt: at(4) });
    const middle = rackAnswer("middle", { trackId: "T1", createdAt: at(3) });
    expect(shape(buildRack([late, middle, you, early]))).toEqual([
      { key: "T1", state: "mine", answers: ["you", "early", "middle", "late"] },
    ]);
  });

  it("orders the CDs: yours first, then those with a new answer, then the rest", () => {
    const viewedFirst = rackAnswer("viewed-first", { viewed: true, createdAt: at(1) });
    const newSecond = rackAnswer("new-second", { createdAt: at(2) });
    const yours = rackAnswer("yours", { mine: true, createdAt: at(9) });
    const viewedThird = rackAnswer("viewed-third", { viewed: true, createdAt: at(3) });
    const newFourth = rackAnswer("new-fourth", { createdAt: at(4) });
    expect(buildRack([viewedFirst, newSecond, viewedThird, newFourth, yours]).map((one) => one.answers[0]?.id)).toEqual([
      "yours",
      "new-second",
      "new-fourth",
      "viewed-first",
      "viewed-third",
    ]);
  });

  it("orders CDs within a group by the earliest answer on each, wherever the input put them", () => {
    const stackEarly = rackAnswer("stack-early", { trackId: "S", viewed: true, createdAt: at(1) });
    const stackLate = rackAnswer("stack-late", { trackId: "S", createdAt: at(8) });
    const single = rackAnswer("single", { trackId: "O", createdAt: at(4) });
    const rack = buildRack([single, stackLate, stackEarly]);
    expect(shape(rack)).toEqual([
      { key: "S", state: "new", answers: ["stack-early", "stack-late"] },
      { key: "O", state: "new", answers: ["single"] },
    ]);
  });

  it("gives an empty rack for no answers, and a CD for every answer otherwise", () => {
    expect(buildRack([])).toEqual([]);
    const two = [rackAnswer("a"), rackAnswer("b")];
    expect(buildRack(two)).toHaveLength(2);
  });
});

describe("newCount", () => {
  it("counts the answers that are someone else's and not yet viewed", () => {
    const answers = [
      rackAnswer("a"),
      rackAnswer("b"),
      rackAnswer("c", { viewed: true }),
      rackAnswer("d", { mine: true }),
      rackAnswer("e", { mine: true, viewed: true }),
    ];
    expect(newCount(answers)).toBe(2);
  });

  it("is 0 when there is nothing new", () => {
    expect(newCount([])).toBe(0);
    expect(newCount([rackAnswer("a", { viewed: true }), rackAnswer("b", { mine: true })])).toBe(0);
  });
});

describe("rackCount", () => {
  const many = (total: number, fresh: number) =>
    Array.from({ length: total }, (_, index) => rackAnswer(`a${index}`, { viewed: index >= fresh }));

  it("says \"1 answer\" for one", () => {
    expect(rackCount(many(1, 0))).toBe("1 answer");
  });

  it("says \"8 answers\" when none is new", () => {
    expect(rackCount(many(8, 0))).toBe("8 answers");
  });

  it("adds \" · M new\" only when some are new", () => {
    expect(rackCount(many(8, 4))).toBe("8 answers · 4 new");
    expect(rackCount(many(1, 1))).toBe("1 answer · 1 new");
  });

  it("counts every answer, yours included, but never yours as new", () => {
    const answers = [rackAnswer("you", { mine: true }), rackAnswer("sam", { viewed: true })];
    expect(rackCount(answers)).toBe("2 answers");
    expect(rackCount([...answers, rackAnswer("riley")])).toBe("3 answers · 1 new");
  });
});

describe("stackNames", () => {
  it("writes one name on its own", () => {
    expect(stackNames(["Sam"])).toBe("Sam");
  });

  it("joins two with \"&\"", () => {
    expect(stackNames(["Sam", "Riley"])).toBe("Sam & Riley");
    expect(stackNames(["You", "Sam"])).toBe("You & Sam");
  });

  it("gives the first two names and then how many others, \"other\" for one", () => {
    expect(stackNames(["Sam", "Riley", "Alex"])).toBe("Sam, Riley & 1 other");
  });

  it("says \"others\" from two up", () => {
    expect(stackNames(["Sam", "Riley", "Alex", "Casey"])).toBe("Sam, Riley & 2 others");
    expect(stackNames(["You", "Sam", "Riley", "Alex", "Casey", "Morgan"])).toBe("You, Sam & 4 others");
  });
});

describe("playLabel", () => {
  it("says how many new ones from 2 up", () => {
    expect(playLabel(4)).toBe("Play the 4 new ones");
    expect(playLabel(2)).toBe("Play the 2 new ones");
  });

  it("says \"Play the new one\" for exactly one", () => {
    expect(playLabel(1)).toBe("Play the new one");
  });

  it("says \"Play all\" when nothing is new", () => {
    expect(playLabel(0)).toBe("Play all");
  });
});

describe("playQueue", () => {
  const you = rackAnswer("you", { trackId: "A", mine: true, createdAt: at(5) });
  const sam = rackAnswer("sam", { trackId: "A", createdAt: at(1) });
  const riley = rackAnswer("riley", { trackId: "B", createdAt: at(2) });
  const alex = rackAnswer("alex", { trackId: "C", viewed: true, createdAt: at(3) });
  const casey = rackAnswer("casey", { trackId: "D", createdAt: at(4) });
  // Rack order: the CD holding yours (you, sam), then new (riley, casey), then viewed (alex).
  const cds = [cd("A", "mine", [you, sam]), cd("B", "new", [riley]), cd("D", "new", [casey]), cd("C", "viewed", [alex])];

  it("\"all\" is every answer in rack order, a stack's answers one after another, from the first", () => {
    const result = playQueue(cds, "all");
    expect(result).toEqual({ queue: [you, sam, riley, casey, alex], start: 0 });
  });

  it("\"new\" is only the new answers in rack order, from the first (a stack's viewed ones left out, yours too)", () => {
    const result = playQueue(cds, "new");
    expect(result).toEqual({ queue: [sam, riley, casey], start: 0 });
    expect(ids(result?.queue ?? [])).not.toContain("alex");
  });

  it("a CD is every answer in rack order, starting at that CD's first answer", () => {
    expect(playQueue(cds, { cd: "A" })).toEqual({ queue: [you, sam, riley, casey, alex], start: 0 });
    expect(playQueue(cds, { cd: "B" })).toEqual({ queue: [you, sam, riley, casey, alex], start: 2 });
    expect(playQueue(cds, { cd: "C" })).toEqual({ queue: [you, sam, riley, casey, alex], start: 4 });
  });

  it("starts at 0 when the CD's key isn't found", () => {
    expect(playQueue(cds, { cd: "NOPE" })).toEqual({ queue: [you, sam, riley, casey, alex], start: 0 });
  });
});
