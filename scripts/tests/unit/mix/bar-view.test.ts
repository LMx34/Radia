// The Feed's Midweek Mix story bar (StoryBar in src/features/mix/bar-view.tsx),
// rendered to markup: the handwritten label and the prompt, "Your mix" in
// its three states, everyone else (unviewed first) with where each leads,
// and stepping aside while the reveal plays. Looks, scrolling sideways and
// taps are checked by hand in a browser.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { BarPerson } from "@/features/mix/bar";
import { StoryBar } from "@/features/mix/bar-view";
import type { LoadedBar } from "@/features/mix/load-bar";
import { SATURDAY_MORNING, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
import { testUser } from "../support/user";

// (A link's onClick isn't markup, so it's left out.)
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode; onClick?: unknown }) => {
    delete rest.onClick;
    return createElement("a", { href, ...rest }, children);
  },
}));

type ReadyBar = Extract<LoadedBar, { status: "ready" }>;

const ALEX = "00000001-0000-4000-8000-000000000001";
const SAM = "00000002-0000-4000-8000-000000000002";
const RILEY = "00000003-0000-4000-8000-000000000003";

const person = (userId: string, name: string, viewed: boolean, answerId: string | null = `answer-${name}`): BarPerson => ({
  userId,
  name,
  photo: `${userId}/face.jpg`,
  answerId,
  viewed,
});

const bar = (changes: { answered?: boolean; now?: number; people?: BarPerson[]; prompt?: string } = {}): ReadyBar => ({
  status: "ready",
  prompt: {
    id: PROMPT.id,
    prompt: changes.prompt ?? PROMPT.prompt,
    opens_at: PROMPT.opens_at,
    closes_at: PROMPT.closes_at,
  },
  you: { id: testUser.id, name: "Test Person", photo: `${testUser.id}/me.jpg`, answered: changes.answered ?? false },
  people: changes.people ?? [],
  now: changes.now ?? WEDNESDAY_NOON,
});

const render = (ready: ReadyBar, reveal = false) => renderToStaticMarkup(createElement(StoryBar, { bar: ready, reveal }));

const decode = (text: string) =>
  text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
const words = (markup: string) => decode(markup.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

// Each link on the bar, in order: its part, state, address and words.
function links(markup: string) {
  return [...markup.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs, inner]) => {
    const attr = (name: string) => decode(attrs.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? "");
    return { part: attr("data-part"), state: attr("data-state"), href: attr("href"), text: words(inner) };
  });
}

describe("the line above the CDs", () => {
  it("says \"Midweek Mix\" in handwriting, then the prompt on the line below", () => {
    const markup = render(bar());
    expect(words(markup)).toMatch(/^Midweek Mix A song for driving home at 2am /);
    expect(markup).toMatch(/class="[^"]*\bblock\b[^"]*font-marker[^"]*"[^>]*>Midweek Mix</);
    expect(markup).toMatch(/data-part="bar-prompt" class="[^"]*\bblock\b[^"]*"/);
  });

  it("shows a long prompt whole, wrapping rather than cut off with \"…\"", () => {
    const long =
      "The song that was playing the first time you realised you'd grown up, the one that takes you straight back to that exact room, that exact year, and the people who were there with you";
    const markup = render(bar({ prompt: long }));
    expect(words(markup)).toContain(long);
    const classes = markup.match(/data-part="bar-prompt" class="([^"]*)"/)?.[1].split(/\s+/) ?? [];
    expect(classes).not.toEqual([]);
    expect(classes.filter((name) => /^(truncate|line-clamp-\d+|whitespace-nowrap|text-ellipsis)$/.test(name))).toEqual([]);
  });
});

describe("\"Your mix\", the first CD", () => {
  it("while it's open and you haven't answered: a dashed outline with a \"+\", opening answering", () => {
    const [first] = links(render(bar()));
    expect(first).toMatchObject({ part: "your-mix", state: "answer", href: "/mix" });
    expect(first.text).toBe("+ Your mix : answer this week’s prompt");
  });

  it("once you've answered: your CD, opening the stories at yours", () => {
    for (const now of [WEDNESDAY_NOON, SATURDAY_MORNING]) {
      const [first] = links(render(bar({ answered: true, now })));
      expect(first).toMatchObject({ part: "your-mix", state: "yours", href: `/mix?person=${testUser.id}` });
    }
  });

  it("once it has closed and you didn't answer: an empty silver CD, opening the rack", () => {
    const markup = render(bar({ now: SATURDAY_MORNING }));
    const [first] = links(markup);
    expect(first).toMatchObject({ part: "your-mix", state: "missed", href: "/mix" });
    expect(markup).toContain('data-part="plain-disc"');
  });

  it("is there even when nobody else has answered", () => {
    expect(links(render(bar())).map((link) => link.part)).toEqual(["your-mix"]);
  });

  // Every class in the markup that animates something.
  const animations = (markup: string) =>
    [...markup.matchAll(/class="([^"]*)"/g)].flatMap(([, classes]) => classes.split(/\s+/)).filter((name) => /animate-/.test(name));

  it("pulses while it's open and you haven't answered, unless the phone asks for reduced motion", () => {
    const people = [person(ALEX, "Alex", false, null)];
    expect(animations(render(bar({ people })))).toEqual(["motion-safe:animate-mix-pulse"]);
  });

  it("stops pulsing once you've answered, or once it has closed", () => {
    const people = [person(ALEX, "Alex", false)];
    for (const changes of [{ answered: true }, { answered: true, now: SATURDAY_MORNING }, { now: SATURDAY_MORNING }]) {
      expect(animations(render(bar({ ...changes, people })))).toEqual([]);
    }
  });
});

describe("everyone else", () => {
  const people = [person(ALEX, "Alex", true), person(SAM, "Sam", false), person(RILEY, "Riley", false)];

  it("comes after \"Your mix\": unviewed (rainbow) first, then viewed (silver), earliest first within each", () => {
    const shown = links(render(bar({ answered: true, people }))).slice(1);
    expect(shown.map((link) => [link.text, link.state])).toEqual([
      ["Sam , new", "new"],
      ["Riley , new", "new"],
      ["Alex , viewed", "viewed"],
    ]);
  });

  it("draws each as a CD with the person's photo in the middle, the rim matching the state (yours rose-gold)", () => {
    const markup = render(bar({ answered: true, people }));
    expect([...markup.matchAll(/data-part="face-disc" data-rim="(\w+)"/g)].map((match) => match[1])).toEqual([
      "mine",
      "new",
      "new",
      "viewed",
    ]);
    const photos = [...markup.matchAll(/src="\/api\/avatars\/([^"]+)"/g)].map((match) => match[1]);
    expect(photos).toEqual([`${testUser.id}/me.jpg`, `${SAM}/face.jpg`, `${RILEY}/face.jpg`, `${ALEX}/face.jpg`]);
  });

  it("opens the stories at that person once you've answered", () => {
    const shown = links(render(bar({ answered: true, people }))).slice(1);
    expect(shown.map((link) => link.href)).toEqual([`/mix?person=${SAM}`, `/mix?person=${RILEY}`, `/mix?person=${ALEX}`]);
  });

  it("opens the stories at that person once it has closed, even if you didn't answer", () => {
    const shown = links(render(bar({ now: SATURDAY_MORNING, people }))).slice(1);
    expect(shown.map((link) => link.href)).toEqual([`/mix?person=${SAM}`, `/mix?person=${RILEY}`, `/mix?person=${ALEX}`]);
  });

  it("opens answering while it's open and you haven't answered (and all are new: you can't have viewed them)", () => {
    const waiting = [person(ALEX, "Alex", false, null), person(SAM, "Sam", false, null)];
    const shown = links(render(bar({ people: waiting }))).slice(1);
    expect(shown).toEqual([
      { part: "person", state: "new", href: "/mix", text: "Alex , new" },
      { part: "person", state: "new", href: "/mix", text: "Sam , new" },
    ]);
  });
});

describe("the Sunday reveal", () => {
  it("hides the whole bar while the reveal is playing", () => {
    expect(render(bar({ answered: true, people: [person(SAM, "Sam", false)] }), true)).toBe("");
  });

  it("shows it otherwise", () => {
    expect(render(bar(), false)).toContain('data-part="story-bar"');
  });
});
