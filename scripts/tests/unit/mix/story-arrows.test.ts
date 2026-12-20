// The faint arrows on the Midweek Mix's stories (PlayerView in
// src/features/mix/player-view.tsx), so it's clear you can move between
// answers (Lewis, 15 December 2026: a friend couldn't tell how to cycle
// through them). Tapping the sides of the story still works too.
// - "Previous answer" on the left of the cover, dimmed and inactive on the
//   first answer (going back from the first stays on it). It's marked
//   aria-disabled rather than disabled, so it keeps the keyboard's focus
//   when going back lands on the first answer;
// - "Next answer" on the right, which on the last answer goes back to
//   everyone's answers instead, and says so.
// They're real buttons, so screen readers can move between answers too, and
// each new answer is announced ("Sam’s answer, 2 of 3").
// What the taps and keys do is checked in a browser; this checks the markup.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LoadedMix } from "@/features/mix/load";
import type { LoadedRack } from "@/features/mix/load-rack";
import { MixPanel } from "@/features/mix/panel";
import type { RackAnswer } from "@/features/mix/rack";
import { answerRow, COVER, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
import { at, rackAnswer } from "./rack-kit";
import { testUser } from "../support/user";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/mix",
  useSearchParams: () => new URLSearchParams(),
}));

const YOU = { id: testUser.id, name: "Test Person", photo: null };
const YOURS = rackAnswer("you", { userId: testUser.id, name: "Test Person", trackId: "T-MINE", createdAt: at(4), mine: true });
const SAM = rackAnswer("sam", { userId: "user-sam", name: "Sam", trackId: "T-SAM", createdAt: at(2), albumArt: COVER });
const ALEX = rackAnswer("alex", { userId: "user-alex", name: "Alex", trackId: "T-ALEX", createdAt: at(1), viewed: true });

const mix: LoadedMix = { status: "ready", prompt: PROMPT, answer: answerRow(), answerers: [], now: WEDNESDAY_NOON };
const rackOf = (answers: RackAnswer[]): LoadedRack => ({ status: "ready", answers, comments: [], likes: [], you: YOU, now: WEDNESDAY_NOON });

// The stories, opened at one person's answer (yours first, then Sam, then Alex).
function storyAt(person: string, answers = [YOURS, SAM, ALEX]) {
  const markup = renderToStaticMarkup(createElement(MixPanel, { mix, rack: rackOf(answers), person }));
  const start = markup.indexOf('data-part="player"');
  expect(start, "the stories are showing").toBeGreaterThan(-1);
  return { markup, place: markup.match(/aria-label="(Answer \d+ of \d+)"/)?.[1] };
}

// A button by its aria-label: its whole opening tag and what's inside it.
function button(markup: string, label: string) {
  const match = markup.match(new RegExp(`<button(?=[^>]*aria-label="${label}")([^>]*)>([\\s\\S]*?)</button>`));
  return match ? { attrs: match[1], inside: match[2], at: match.index ?? -1 } : null;
}

// The polite announcement: its whole text.
function announced(markup: string) {
  return markup.match(/<[a-z]+(?=[^>]*aria-live="polite")[^>]*>([^<]*)</)?.[1];
}

const INACTIVE = /\saria-disabled="true"/;
const DISABLED = /\sdisabled=""/;

const PREVIOUS = "Previous answer";
const NEXT = "Next answer";
const TO_RACK = "Back to everyone’s answers";

describe("the stories' arrows", () => {
  it("on the first answer: \"Previous answer\" is there but inactive (and still focusable), \"Next answer\" works", () => {
    const { markup, place } = storyAt(testUser.id);
    expect(place).toBe("Answer 1 of 3");
    expect(button(markup, PREVIOUS)?.attrs).toMatch(INACTIVE);
    expect(button(markup, PREVIOUS)?.attrs).not.toMatch(DISABLED);
    expect(button(markup, NEXT)).not.toBeNull();
    expect(button(markup, NEXT)?.attrs).not.toMatch(INACTIVE);
    expect(button(markup, NEXT)?.attrs).not.toMatch(DISABLED);
  });

  it("in the middle: both work", () => {
    const { markup, place } = storyAt("user-sam");
    expect(place).toBe("Answer 2 of 3");
    for (const label of [PREVIOUS, NEXT]) {
      expect(button(markup, label)?.attrs, label).not.toMatch(INACTIVE);
      expect(button(markup, label)?.attrs, label).not.toMatch(DISABLED);
    }
  });

  it("on the last answer: the right one says it goes back to everyone's answers", () => {
    const { markup, place } = storyAt("user-alex");
    expect(place).toBe("Answer 3 of 3");
    expect(button(markup, NEXT)).toBeNull();
    expect(button(markup, TO_RACK)).not.toBeNull();
    for (const label of [PREVIOUS, TO_RACK]) {
      expect(button(markup, label)?.attrs, label).not.toMatch(INACTIVE);
      expect(button(markup, label)?.attrs, label).not.toMatch(DISABLED);
    }
  });

  it("with a single answer: back is inactive and the right one goes back to everyone's answers", () => {
    const { markup, place } = storyAt(testUser.id, [YOURS]);
    expect(place).toBe("Answer 1 of 1");
    expect(button(markup, PREVIOUS)?.attrs).toMatch(INACTIVE);
    expect(button(markup, PREVIOUS)?.attrs).not.toMatch(DISABLED);
    expect(button(markup, TO_RACK)).not.toBeNull();
  });

  it("the dimmed arrow doesn't look pressed or hovered, as it does nothing", () => {
    const first = storyAt(testUser.id).markup;
    const dimmed = button(first, PREVIOUS)?.inside ?? "";
    expect(dimmed).toMatch(/^<span class="/);
    expect(dimmed).not.toMatch(/^<span class="[^"]*(active|hover):/);
    const working = button(first, NEXT)?.inside ?? "";
    expect(working).toMatch(/^<span class="[^"]*group-active\/arrow:scale-90/);
    expect(working).toMatch(/^<span class="[^"]*hover:/);
  });

  it("announce each answer to screen readers: whose it is and where it is", () => {
    expect(announced(storyAt(testUser.id).markup)).toBe("Your answer, 1 of 3");
    expect(announced(storyAt("user-sam").markup)).toBe("Sam’s answer, 2 of 3");
    expect(announced(storyAt("user-alex").markup)).toBe("Alex’s answer, 3 of 3");
  });

  it("are read in order: previous, the cover, then next", () => {
    const { markup } = storyAt("user-sam");
    const cover = markup.indexOf('alt="Album cover for');
    expect(cover).toBeGreaterThan(-1);
    expect(button(markup, PREVIOUS)?.at).toBeLessThan(cover);
    expect(button(markup, NEXT)?.at).toBeGreaterThan(cover);
  });

  it("are at least 44px to tap, with their chevrons hidden from screen readers", () => {
    const { markup } = storyAt("user-sam");
    for (const label of [PREVIOUS, NEXT]) {
      const found = button(markup, label);
      expect(found, label).not.toBeNull();
      expect(found?.attrs, label).toMatch(/class="[^"]*\bsize-11\b/);
      expect(found?.attrs, label).toMatch(/type="button"/);
      expect(found?.inside, label).toMatch(/^<span[^>]*><svg[^>]*aria-hidden="true"/);
    }
  });
});
