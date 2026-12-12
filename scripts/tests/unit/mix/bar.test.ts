// The Feed story bar's pure part (src/features/mix/bar.ts): what "Your mix"
// is, the order of everyone after it, and where each CD leads.
import { describe, expect, it } from "vitest";
import {
  mixHref,
  orderBar,
  personHref,
  personParam,
  yourMix,
  yourMixHref,
  type BarPerson,
} from "@/features/mix/bar";

const person = (userId: string, viewed: boolean): BarPerson => ({
  userId,
  name: userId,
  photo: null,
  answerId: `answer-${userId}`,
  viewed,
});

describe("yourMix", () => {
  it("is \"answer\" while it's open and you haven't answered", () => {
    expect(yourMix(true, false)).toBe("answer");
  });

  it("is \"yours\" once you've answered, open or closed", () => {
    expect(yourMix(true, true)).toBe("yours");
    expect(yourMix(false, true)).toBe("yours");
  });

  it("is \"missed\" once it has closed and you didn't answer", () => {
    expect(yourMix(false, false)).toBe("missed");
  });
});

describe("orderBar", () => {
  it("puts the people you haven't viewed first, keeping earliest-first within each group", () => {
    const people = [person("a", true), person("b", false), person("c", true), person("d", false)];
    expect(orderBar(people).map((p) => p.userId)).toEqual(["b", "d", "a", "c"]);
  });

  it("keeps everyone, and leaves the list it was given as it was", () => {
    const people = [person("a", true), person("b", false)];
    const copy = [...people];
    expect(orderBar(people)).toHaveLength(2);
    expect(people).toEqual(copy);
  });

  it("is empty with nobody", () => {
    expect(orderBar([])).toEqual([]);
  });
});

describe("where the CDs lead", () => {
  const ID = "00000001-0000-4000-8000-000000000001";

  it("opens the pop-out at /mix, or at one person with ?person=", () => {
    expect(mixHref()).toBe("/mix");
    expect(mixHref(ID)).toBe(`/mix?person=${ID}`);
    expect(mixHref("a b&c")).toBe("/mix?person=a%20b%26c");
  });

  it("sends a tap on someone to answering while it's open and you haven't answered", () => {
    expect(personHref(ID, true, false)).toBe("/mix");
  });

  it("otherwise opens the stories at that person", () => {
    expect(personHref(ID, true, true)).toBe(`/mix?person=${ID}`);
    expect(personHref(ID, false, false)).toBe(`/mix?person=${ID}`);
    expect(personHref(ID, false, true)).toBe(`/mix?person=${ID}`);
  });

  it("opens \"Your mix\" at your answer once you've answered, and plainly otherwise", () => {
    expect(yourMixHref(ID, "yours")).toBe(`/mix?person=${ID}`);
    expect(yourMixHref(ID, "answer")).toBe("/mix");
    expect(yourMixHref(ID, "missed")).toBe("/mix");
  });
});

describe("personParam", () => {
  it("reads ?person= as the page is given it", () => {
    expect(personParam("abc")).toBe("abc");
    expect(personParam(["abc", "def"])).toBe("abc");
  });

  it("is null when it's missing or empty", () => {
    expect(personParam(undefined)).toBeNull();
    expect(personParam("")).toBeNull();
    expect(personParam([])).toBeNull();
  });
});
