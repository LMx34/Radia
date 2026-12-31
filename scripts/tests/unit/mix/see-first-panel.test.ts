// The Midweek Mix pop-out while it's open and you haven't answered (MixPanel
// in src/features/mix/panel.tsx), rendered to markup:
// - "answer" (as it opens): the pinned prompt card, then the rack of your
//   people's answers, with a blank CD first ("Add yours", which opens the
//   search);
// - "answering" (`add`, from /mix?add=1): the song search;
// - `person` (from /mix?person=…): the player at their answer.
// Also RackSection's onAdd (src/features/mix/rack-view.tsx). What taps and
// going back do, keeping a chosen song, and sound stopping are checked by
// hand in a browser. The other views are in panel.test.ts and
// panel-rack.test.ts.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LoadedMix } from "@/features/mix/load";
import type { LoadedRack } from "@/features/mix/load-rack";
import { MixPanel } from "@/features/mix/panel";
import { buildRack, type RackAnswer } from "@/features/mix/rack";
import { RackSection } from "@/features/mix/rack-view";
import { answerRow, SATURDAY_MORNING, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
import {
  captionBoxes,
  classesOf,
  closeOf,
  insideOf,
  part,
  searchBoxes,
  story,
  tagsOf,
  textOf,
  viewOf,
  visible,
  words,
  type Tag,
} from "./markup-kit";
import { at, rackAnswer } from "./rack-kit";
import { testUser } from "../support/user";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode; onClick?: unknown }) => {
    delete rest.onClick;
    return createElement("a", { href, ...rest }, children);
  },
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/mix",
  useSearchParams: () => new URLSearchParams(),
}));

type Ready = Extract<LoadedMix, { status: "ready" }>;
const ready = (changes: Partial<Ready> = {}): LoadedMix => ({
  status: "ready",
  prompt: PROMPT,
  answer: null,
  now: WEDNESDAY_NOON,
  ...changes,
});
const unanswered = ready();

const YOU = { id: testUser.id, name: "Test Person", photo: "me/my-face.jpg" };
const rackOf = (answers: RackAnswer[]): LoadedRack => ({ status: "ready", answers, comments: [], likes: [], you: YOU, now: WEDNESDAY_NOON });
const ERRORED: LoadedRack = { status: "error" };

// Three of your people. Alex's (the earliest) is the only one you've viewed,
// so the rack's usual order is Sam, Riley, Alex.
const ALEX = rackAnswer("alex", { userId: "user-alex", name: "Alex", photo: "p/face-3.jpg", createdAt: at(1), viewed: true });
const SAM = rackAnswer("sam", { userId: "user-sam", name: "Sam", photo: "p/face-1.jpg", createdAt: at(2) });
const RILEY = rackAnswer("riley", { userId: "user-riley", name: "Riley", photo: "p/face-2.jpg", createdAt: at(3) });
const YOURS = rackAnswer("you", { userId: testUser.id, name: "Test Person", createdAt: at(4), mine: true });
const THEIRS = [ALEX, SAM, RILEY];

const DEADLINE = "Submissions close Friday night 11:59pm";
const SUBMIT = "Submit · this one’s final";
const UNLOADED = "Couldn’t load the answers. Close the mix and try again.";
// Every line the rack can have in place of answers, which a rack holding only
// the blank CD has none of.
const OTHER_LINES = [
  "Nobody else has answered yet",
  "Nobody answered this one",
  "Everyone’s answers will show here soon",
  "You missed this one",
  "Couldn’t load",
];

type Extra = { rack?: LoadedRack; person?: string | null; add?: boolean };
const render = (mix: LoadedMix, extra: Extra = {}) => visible(renderToStaticMarkup(createElement(MixPanel, { mix, ...extra })));

const blankCds = (markup: string) => part(markup, "add-yours");
const cds = (markup: string) => part(markup, "cd");

// What each slot on the rack holds, in order: "add-yours", or the song.
function slots(markup: string): string[] {
  const rack = part(markup, "rack")[0];
  if (!rack) return [];
  const inside = insideOf(markup, rack);
  return tagsOf(inside)
    .filter((tag) => tag.name === "li")
    .map((slot) => {
      const held = insideOf(inside, slot);
      return blankCds(held).length > 0 ? "add-yours" : (held.match(/Song \w+/)?.[0] ?? "something else");
    });
}

// The blank CD's own markup, or "" if there isn't one.
function blankCd(markup: string): string {
  const tag = blankCds(markup)[0];
  return tag ? markup.slice(tag.start, closeOf(markup, tag)) : "";
}

const buttonNames = (markup: string) => tagsOf(markup).filter((tag: Tag) => tag.name === "button").map((tag) => textOf(markup, tag));

describe("opening the mix before you've answered", () => {
  it("shows the pinned prompt card and the rack of your people's answers, not the search", () => {
    const markup = render(unanswered, { rack: rackOf(THEIRS) });
    expect(viewOf(markup)).toBe("answer");
    const prompt = part(markup, "prompt");
    expect(prompt).toHaveLength(1);
    expect(prompt.map((card) => textOf(markup, card)).join()).toContain(PROMPT.prompt);
    expect(prompt.map((card) => textOf(markup, card)).join()).toContain(DEADLINE);
    const rack = part(markup, "rack");
    expect(rack).toHaveLength(1);
    expect(prompt[0]?.start ?? Infinity).toBeLessThan(rack[0]?.start ?? -1);
    expect(cds(markup)).toHaveLength(3);
    expect(searchBoxes(markup)).toEqual([]);
    expect(captionBoxes(markup)).toEqual([]);
    expect(buttonNames(markup)).not.toContain(SUBMIT);
  });

  it("has the blank CD in the first slot, then the other CDs in their usual order", () => {
    expect(slots(render(unanswered, { rack: rackOf(THEIRS) }))).toEqual(["add-yours", "Song sam", "Song riley", "Song alex"]);
  });

  it("says Add yours under the blank CD, whether or not anyone else has answered", () => {
    for (const answers of [THEIRS, [SAM], []]) {
      const markup = render(unanswered, { rack: rackOf(answers) });
      expect(blankCds(markup), `${answers.length} answers`).toHaveLength(1);
      expect(words(blankCd(markup))).toMatch(/\bAdd yours$/);
    }
  });

  it("makes the blank CD a button that can be pressed", () => {
    const [tag] = blankCds(render(unanswered, { rack: rackOf(THEIRS) }));
    expect(tag?.name).toBe("button");
    expect(tag?.attrs).not.toHaveProperty("disabled");
  });

  it("draws the blank CD round, with a dashed outline and a lilac plus, and no photo", () => {
    const blank = blankCd(render(unanswered, { rack: rackOf(THEIRS) }));
    expect(blank).toMatch(/rounded-full|<circle/);
    expect(blank).toMatch(/border-dashed|stroke-dasharray/);
    expect(blank).toMatch(/(text|stroke|fill)-lilac\b|var\(--color-lilac\)/);
    expect(words(blank).startsWith("+") || blank.includes("<svg")).toBe(true);
    expect(blank).not.toMatch(/<img|\/api\/avatars|my-face/);
  });

  it("pulses the blank CD like Your mix on the Feed, unless the phone asks for reduced motion", () => {
    const blank = blankCd(render(unanswered, { rack: rackOf(THEIRS) }));
    expect(tagsOf(blank).flatMap(classesOf).filter((name) => name.includes("animate-"))).toEqual(["motion-safe:animate-mix-pulse"]);
  });

  it("never counts the blank CD in the count line", () => {
    const markup = render(unanswered, { rack: rackOf(THEIRS) });
    expect(blankCds(markup)).toHaveLength(1);
    expect(part(markup, "rack-meta").map((line) => textOf(markup, line))).toEqual(["3 answers · 2 new"]);
  });

  it("shows only the blank CD when nobody has answered: no count and no other message", () => {
    const markup = render(unanswered, { rack: rackOf([]) });
    expect(viewOf(markup)).toBe("answer");
    expect(slots(markup)).toEqual(["add-yours"]);
    const text = words(markup);
    expect(text).not.toMatch(/\b\d+ answers?\b/);
    for (const line of OTHER_LINES) expect(text).not.toContain(line);
  });

  it("still has the blank CD when the answers can't be loaded, with the error line under it", () => {
    const markup = render(unanswered, { rack: ERRORED });
    expect(viewOf(markup)).toBe("answer");
    const [blank] = blankCds(markup);
    expect(blank?.name).toBe("button");
    expect(blank?.attrs).not.toHaveProperty("disabled");
    expect(words(markup.slice(blank ? closeOf(markup, blank) : markup.length))).toContain(UNLOADED);
    expect(cds(markup)).toEqual([]);
    expect(words(markup)).not.toMatch(/\b\d+ answers?\b/);
  });

  it("has the blank CD only while it's open and you haven't answered", () => {
    expect(blankCds(render(unanswered, { rack: rackOf(THEIRS) }))).toHaveLength(1);
    for (const [name, mix, answers] of [
      ["answered, open", ready({ answer: answerRow() }), [...THEIRS, YOURS]],
      ["answered, closed", ready({ answer: answerRow(), now: SATURDAY_MORNING }), [...THEIRS, YOURS]],
      ["missed", ready({ now: SATURDAY_MORNING }), THEIRS],
      ["missed, and nobody answered", ready({ now: SATURDAY_MORNING }), []],
    ] as const) {
      const markup = render(mix, { rack: rackOf([...answers]) });
      expect(part(markup, "rack"), name).toHaveLength(1);
      expect(blankCds(markup), name).toEqual([]);
      expect(words(markup), name).not.toContain("Add yours");
      expect(blankCds(render(mix, { rack: ERRORED })), `${name}, answers not loaded`).toEqual([]);
    }
  });
});

describe("opening straight at the search", () => {
  it("shows the song search in place of the rack", () => {
    const markup = render(unanswered, { rack: rackOf(THEIRS), add: true });
    expect(viewOf(markup)).toBe("answering");
    expect(searchBoxes(markup)).toHaveLength(1);
    expect(captionBoxes(markup)).toHaveLength(1);
    expect(buttonNames(markup)).toContain(SUBMIT);
    expect(part(markup, "prompt")).toHaveLength(1);
    expect(part(markup, "rack")).toEqual([]);
    expect(cds(markup)).toEqual([]);
    expect(blankCds(markup)).toEqual([]);
  });

  it("no longer says who has answered, or shows their photos", () => {
    for (const answers of [THEIRS, []]) {
      const markup = render(unanswered, { rack: rackOf(answers), add: true });
      expect(searchBoxes(markup)).toHaveLength(1);
      expect(words(markup)).not.toMatch(/ha(s|ve) answered|answer to see|be the first/i);
      expect(markup).not.toMatch(/\/api\/avatars|face-\d\.jpg/);
    }
  });

  it("works when the answers can't be loaded", () => {
    const markup = render(unanswered, { rack: ERRORED, add: true });
    expect(viewOf(markup)).toBe("answering");
    expect(searchBoxes(markup)).toHaveLength(1);
    expect(words(markup)).not.toContain(UNLOADED);
  });

  it("only happens while it's open and you haven't answered: otherwise it's ignored", () => {
    expect(viewOf(render(unanswered, { rack: rackOf(THEIRS), add: true }))).toBe("answering");
    for (const [mix, view, answers] of [
      [ready({ answer: answerRow() }), "answered", [...THEIRS, YOURS]],
      [ready({ answer: answerRow(), now: SATURDAY_MORNING }), "answered", [...THEIRS, YOURS]],
      [ready({ now: SATURDAY_MORNING }), "missed", THEIRS],
    ] as const) {
      const markup = render(mix, { rack: rackOf([...answers]), add: true });
      expect(viewOf(markup)).toBe(view);
      expect(searchBoxes(markup)).toEqual([]);
      expect(part(markup, "rack")).toHaveLength(1);
    }
  });
});

describe("opening at a person before you've answered", () => {
  it("opens the player at their answer, with the whole rack queued", () => {
    const rack = rackOf(THEIRS);
    expect(story(render(unanswered, { rack, person: "user-riley" }))).toEqual({ place: "Answer 2 of 3", name: "Riley" });
    expect(story(render(unanswered, { rack, person: "user-alex" }))).toEqual({ place: "Answer 3 of 3", name: "Alex" });
  });

  it("lets you like and comment on their answer", () => {
    const markup = render(unanswered, { rack: rackOf(THEIRS), person: "user-sam" });
    const heart = part(markup, "like")[0];
    expect(heart?.attrs["aria-label"]).toBe("Like Sam’s answer");
    expect(heart?.attrs).not.toHaveProperty("disabled");
    expect(tagsOf(markup).filter((tag) => tag.name === "textarea" && tag.attrs.name === "body")).toHaveLength(1);
  });

  it("opens at them rather than the search when the address asks for both", () => {
    const markup = render(unanswered, { rack: rackOf(THEIRS), person: "user-sam", add: true });
    expect(story(markup)).toEqual({ place: "Answer 1 of 3", name: "Sam" });
    expect(searchBoxes(markup)).toEqual([]);
  });

  it("opens the rack, with the blank CD, for someone whose answer you can't see", () => {
    for (const person of ["user-nobody", testUser.id]) {
      const markup = render(unanswered, { rack: rackOf(THEIRS), person });
      expect(story(markup)).toBeNull();
      expect(viewOf(markup)).toBe("answer");
      expect(slots(markup)).toEqual(["add-yours", "Song sam", "Song riley", "Song alex"]);
    }
  });
});

describe("RackSection", () => {
  const section = (onAdd?: () => void) =>
    renderToStaticMarkup(createElement(RackSection, { cds: buildRack(THEIRS), answers: THEIRS, open: true, onOpen: () => {}, onAdd }));

  it("puts the blank CD first when it's given onAdd, and has none without it", () => {
    expect(slots(section(() => {}))).toEqual(["add-yours", "Song sam", "Song riley", "Song alex"]);
    expect(slots(section())).toEqual(["Song sam", "Song riley", "Song alex"]);
  });
});
