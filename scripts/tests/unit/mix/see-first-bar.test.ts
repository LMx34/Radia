// The Feed's Midweek Mix story bar before you've answered (see the mix before
// you answer): everyone's CD opens the player at their answer, rainbow until
// you've viewed it and then silver, and "Your mix" opens the search straight
// away (/mix?add=1). The addresses are in src/features/mix/bar.ts, the bar in
// src/features/mix/bar-view.tsx. Everything that's the same whether or not
// you've answered is in bar.test.ts and bar-view.test.ts.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ADD_PARAM, addHref, addParam, yourMixHref, type BarPerson } from "@/features/mix/bar";
import { StoryBar } from "@/features/mix/bar-view";
import { PROMPT, WEDNESDAY_NOON } from "./answer-kit";
import { decode, words } from "./markup-kit";
import { testUser } from "../support/user";

// (A link's onClick isn't markup, so it's left out.)
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode; onClick?: unknown }) => {
    delete rest.onClick;
    return createElement("a", { href, ...rest }, children);
  },
}));

describe("the address that opens the search", () => {
  it("is /mix?add=1", () => {
    expect(ADD_PARAM).toBe("add");
    expect(addHref()).toBe("/mix?add=1");
  });

  it("is read from ?add= only when its first value is 1", () => {
    expect(addParam("1")).toBe(true);
    expect(addParam(["1", "0"])).toBe(true);
    for (const value of [undefined, "", "0", "true", "yes", "11", "01", " 1", [], ["0", "1"], ["", "1"]]) {
      expect(addParam(value), JSON.stringify(value)).toBe(false);
    }
  });

  it("is where Your mix leads while you haven't answered", () => {
    expect(yourMixHref(testUser.id, "answer")).toBe("/mix?add=1");
  });
});

describe("the bar while the mix is open and you haven't answered", () => {
  const ALEX = "00000001-0000-4000-8000-000000000001";
  const SAM = "00000002-0000-4000-8000-000000000002";
  const RILEY = "00000003-0000-4000-8000-000000000003";
  const person = (userId: string, name: string, viewed: boolean): BarPerson => ({
    userId,
    name,
    photo: `${userId}/face.jpg`,
    answerId: `answer-${name}`,
    viewed,
  });

  const markup = renderToStaticMarkup(
    createElement(StoryBar, {
      bar: {
        status: "ready",
        prompt: { id: PROMPT.id, prompt: PROMPT.prompt, opens_at: PROMPT.opens_at, closes_at: PROMPT.closes_at },
        you: { id: testUser.id, name: "Test Person", photo: null, answered: false },
        people: [person(ALEX, "Alex", true), person(SAM, "Sam", false), person(RILEY, "Riley", false)],
        now: WEDNESDAY_NOON,
      },
      reveal: false,
    }),
  );
  const links = [...markup.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs, inside]) => {
    const attr = (name: string) => decode(attrs.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? "");
    return { part: attr("data-part"), state: attr("data-state"), href: attr("href"), text: words(inside) };
  });

  it("opens the search from Your mix, its first CD", () => {
    expect(links[0]).toMatchObject({ part: "your-mix", state: "answer", href: "/mix?add=1" });
  });

  it("opens the player at each person's answer, the ones you haven't viewed (rainbow) before the ones you have (silver)", () => {
    expect(links.slice(1)).toEqual([
      { part: "person", state: "new", href: `/mix?person=${SAM}`, text: "Sam , new" },
      { part: "person", state: "new", href: `/mix?person=${RILEY}`, text: "Riley , new" },
      { part: "person", state: "viewed", href: `/mix?person=${ALEX}`, text: "Alex , viewed" },
    ]);
  });
});
