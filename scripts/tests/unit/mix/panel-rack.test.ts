// The rack in the Midweek Mix pop-out (MixPanel with a `rack`, in
// src/features/mix/panel.tsx), rendered to markup. In the "answered" and
// "missed" views the rack replaces the "answers will show here soon" line:
// a meta line (the count and when it closes), a CD for each song (a button
// that names the song, who chose it and whether it's yours or new), and the
// play button. The other views show no rack. Looks, taps and the player are
// checked by hand in a browser.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LoadedMix } from "@/features/mix/load";
import type { LoadedRack } from "@/features/mix/load-rack";
import { MixPanel } from "@/features/mix/panel";
import type { RackAnswer } from "@/features/mix/rack";
import { answerRow, FRIDAY_MORNING, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
import { at, rackAnswer } from "./rack-kit";
import { testUser } from "../support/user";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));
vi.mock("next/navigation", async (importOriginal) => {
  const { Redirect } = await import("../support/next");
  return {
    ...(await importOriginal<typeof import("next/navigation")>()),
    useRouter: () => ({ refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} }),
    usePathname: () => "/mix",
    useSearchParams: () => new URLSearchParams(),
    redirect: (url: string) => {
      throw new Redirect(url);
    },
    notFound: () => {
      throw new Error("notFound");
    },
  };
});

const YOU = { id: testUser.id, name: "Test Person", photo: null };
const rackOf = (answers: RackAnswer[]): LoadedRack => ({ status: "ready", answers, comments: [], you: YOU, now: WEDNESDAY_NOON });
const ERRORED: LoadedRack = { status: "error" };

type Ready = Extract<LoadedMix, { status: "ready" }>;
const ready = (changes: Partial<Ready> = {}): LoadedMix => ({
  status: "ready",
  prompt: PROMPT,
  answer: null,
  answerers: [],
  now: WEDNESDAY_NOON,
  ...changes,
});
const answeredOpen = ready({ answer: answerRow() });
const answeredClosed = ready({ answer: answerRow(), now: FRIDAY_MORNING });
const missed = ready({ now: FRIDAY_MORNING });
const answering = ready();

const render = (mix: LoadedMix, rack?: LoadedRack) => renderToStaticMarkup(createElement(MixPanel, { mix, rack }));

const SOON = "Everyone’s answers will show here soon.";
const ALONE = "Nobody else has answered yet. Pull down to check again.";
const NOBODY = "Nobody answered this one.";
const UNLOADED = "Couldn’t load the answers. Pull down to try again.";

// Three of your people, and you, for a full rack.
const SAM = rackAnswer("sam", {
  name: "Sam",
  photo: "p/face-1.jpg",
  trackId: "T-SHARED",
  title: "Mr. Brightside",
  artist: "The Killers",
  createdAt: at(2),
});
const RILEY = rackAnswer("riley", { name: "Riley", photo: "p/face-2.jpg", trackId: "T-SHARED", title: "Mr. Brightside", artist: "The Killers", createdAt: at(3), viewed: true });
const ALEX = rackAnswer("alex", { name: "Alex", photo: "p/face-3.jpg", trackId: "T-OTHER", title: "Another Song", artist: "Another Artist", createdAt: at(1), viewed: true });
const YOURS = rackAnswer("you", { name: "Test Person", photo: null, trackId: "T-MINE", title: "My Own Song", artist: "Me", createdAt: at(4), mine: true });

// --- Reading the markup (as in panel.test.ts) ------------------------------

type Tag = { name: string; attrs: Record<string, string>; start: number; end: number; selfClosing: boolean };

const decode = (text: string) =>
  text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

function tagsOf(markup: string): Tag[] {
  const found: Tag[] = [];
  const opening = /<([a-zA-Z][\w-]*)((?:\s+[\w:.-]+(?:="[^"]*")?)*)\s*(\/?)>/g;
  for (let match = opening.exec(markup); match; match = opening.exec(markup)) {
    const attrs = Object.fromEntries([...match[2].matchAll(/([\w:.-]+)="([^"]*)"/g)].map(([, key, value]) => [key, decode(value)]));
    found.push({ name: match[1], attrs, start: match.index, end: opening.lastIndex, selfClosing: match[3] === "/" });
  }
  return found;
}

function closeOf(markup: string, tag: Tag): number {
  if (tag.selfClosing) return tag.end;
  const pattern = new RegExp(`<${tag.name}(?=[\\s/>])[^>]*?(/?)>|</${tag.name}>`, "g");
  pattern.lastIndex = tag.end;
  let depth = 1;
  for (let match = pattern.exec(markup); match; match = pattern.exec(markup)) {
    if (match[0].startsWith("</")) {
      depth -= 1;
      if (depth === 0) return match.index;
    } else if (match[1] !== "/") {
      depth += 1;
    }
  }
  return tag.end;
}

const words = (markup: string) =>
  decode(markup.replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

const textOf = (markup: string, tag: Tag) => words(markup.slice(tag.end, closeOf(markup, tag)));
const regionOf = (markup: string, tag: Tag) => markup.slice(tag.start, closeOf(markup, tag));
const part = (markup: string, name: string) => tagsOf(markup).filter((tag) => tag.attrs["data-part"] === name);
const cds = (markup: string) => part(markup, "cd");
const wordsBefore = (markup: string, position: number) => words(markup.slice(0, position)).length;
const playButtons = (markup: string) =>
  tagsOf(markup).filter((tag) => tag.name === "button" && /^Play (the .+|all)$/.test(textOf(markup, tag)));
const classesIn = (markup: string, tag: Tag) =>
  tagsOf(markup)
    .filter((other) => other.start >= tag.start && other.start < closeOf(markup, tag))
    .flatMap((other) => (other.attrs.class ?? "").split(/\s+/));

// A CD as a test reads it.
const cdSummary = (markup: string) =>
  cds(markup).map((tag) => ({ state: tag.attrs["data-state"], count: tag.attrs["data-count"], text: textOf(markup, tag), tag: tag.name }));

const FULL = [SAM, RILEY, ALEX, YOURS];

describe("which views show the rack", () => {
  it.each([
    ["answered, open", answeredOpen],
    ["answered, closed", answeredClosed],
    ["missed", missed],
  ] as const)("%s: shows the rack, and no \"answers will show here soon\" line", (_name, mix) => {
    const markup = render(mix, rackOf(FULL));
    expect(part(markup, "rack")).toHaveLength(1);
    expect(words(markup)).not.toContain(SOON);
  });

  it.each([
    ["answering", answering],
    ["empty", { status: "empty" } as LoadedMix],
    ["error", { status: "error" } as LoadedMix],
  ] as const)("%s: shows no rack, nor anything from it", (name, mix) => {
    const markup = render(mix, rackOf(FULL));
    expect(part(markup, "rack"), name).toEqual([]);
    expect(cds(markup)).toEqual([]);
    expect(playButtons(markup)).toEqual([]);
    expect(words(markup)).not.toContain(ALONE);
    expect(words(markup)).not.toContain(NOBODY);
    expect(words(markup)).not.toContain(UNLOADED);
    // (while the same rack does show in a view that has one)
    expect(part(render(answeredOpen, rackOf(FULL)), "rack")).toHaveLength(1);
  });

  it("without a rack, the panel is as before: the placeholder line and no rack", () => {
    for (const mix of [answeredOpen, missed]) {
      const markup = render(mix);
      expect(words(markup)).toContain(SOON);
      expect(part(markup, "rack")).toEqual([]);
    }
    // …and with one, the same view has the rack instead.
    expect(part(render(answeredOpen, rackOf(FULL)), "rack")).toHaveLength(1);
  });
});

describe("the meta line", () => {
  it("is the first thing in the rack, with the count and when it closes", () => {
    const markup = render(answeredOpen, rackOf(FULL));
    const rack = part(markup, "rack")[0];
    const meta = part(markup, "rack-meta")[0];
    expect(rack, "the rack").toBeDefined();
    expect(meta, "its meta line").toBeDefined();
    if (!rack || !meta) return;
    expect(meta.start).toBeGreaterThan(rack.start);
    expect(meta.start).toBeLessThan(closeOf(markup, rack));
    expect(meta.start).toBeLessThan(cds(markup)[0]?.start ?? Infinity);
    const text = textOf(markup, meta);
    // Four answers (yours included), two of them new (Sam's; Riley's is viewed).
    expect(text).toContain("4 answers · 1 new");
    expect(text).toContain("Closes Thu 11:59pm");
    expect(text.indexOf("4 answers")).toBeLessThan(text.indexOf("Closes"));
  });

  it("says \"Closed\" once the mix has closed, and leaves out \"new\" when nothing is", () => {
    const seen = [{ ...SAM, viewed: true }, RILEY, ALEX, YOURS];
    const markup = render(answeredClosed, rackOf(seen));
    const meta = part(markup, "rack-meta")[0];
    const text = meta ? textOf(markup, meta) : "";
    expect(text).toContain("4 answers");
    expect(text).not.toContain("new");
    expect(text).toContain("Closed");
    expect(text).not.toContain("Closes");
  });

  it("says \"1 answer\" for one, with \" · 1 new\" when it's someone else's", () => {
    const markup = render(missed, rackOf([SAM]));
    const meta = part(markup, "rack-meta")[0];
    expect(meta ? textOf(markup, meta) : "").toContain("1 answer · 1 new");
  });
});

describe("the CDs", () => {
  it("are buttons, one per song, each with its state and how many answers it holds", () => {
    const found = cdSummary(render(answeredOpen, rackOf(FULL)));
    expect(found.map((one) => [one.tag, one.state, one.count])).toEqual([
      ["button", "mine", "1"],
      ["button", "new", "2"],
      ["button", "viewed", "1"],
    ]);
  });

  it("are in rack order: yours first, then CDs with something new, then the rest", () => {
    const found = cdSummary(render(answeredOpen, rackOf(FULL)));
    expect(found.map((one) => one.text)).toEqual([
      expect.stringContaining("My Own Song"),
      expect.stringContaining("Mr. Brightside"),
      expect.stringContaining("Another Song"),
    ]);
  });

  it("show the song's title and the name of who chose it", () => {
    const found = cdSummary(render(answeredOpen, rackOf(FULL)));
    expect(found[0]?.text).toContain("My Own Song");
    expect(found[0]?.text).toContain("You");
    expect(found[2]?.text).toContain("Another Song");
    expect(found[2]?.text).toContain("Alex");
  });

  it("show \"×2\" and both names on a stack, and no \"×\" on a single", () => {
    const found = cdSummary(render(answeredOpen, rackOf(FULL)));
    expect(found[1]?.text).toContain("×2");
    expect(found[1]?.text).toContain("Sam & Riley");
    expect(found[0]?.text).not.toContain("×");
    expect(found[2]?.text).not.toContain("×");
  });

  it("call your own answer \"You\" and put it first in a stack: \"You & Sam\"", () => {
    const together = [
      { ...YOURS, trackId: "T-SHARED", title: "Mr. Brightside", artist: "The Killers", createdAt: at(9) },
      SAM,
    ];
    const found = cdSummary(render(answeredOpen, rackOf(together)));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ state: "mine", count: "2" });
    expect(found[0]?.text).toContain("You & Sam");
    expect(found[0]?.text).toContain("×2");
  });

  it("write three or more as \"Sam, Riley & 1 other\", with \"×3\"", () => {
    const casey = rackAnswer("casey", { name: "Casey", photo: "p/face-4.jpg", trackId: "T-SHARED", title: "Mr. Brightside", artist: "The Killers", createdAt: at(5) });
    const found = cdSummary(render(missed, rackOf([SAM, RILEY, casey])));
    expect(found).toHaveLength(1);
    expect(found[0]?.count).toBe("3");
    expect(found[0]?.text).toContain("Sam, Riley & 1 other");
    expect(found[0]?.text).toContain("×3");
  });

  it("show at most three avatars on a stack, the first three in order", () => {
    const more = ["Casey", "Morgan"].map((name, index) =>
      rackAnswer(name.toLowerCase(), { name, photo: `p/face-${index + 4}.jpg`, trackId: "T-SHARED", title: "Mr. Brightside", artist: "The Killers", createdAt: at(5 + index) }),
    );
    const markup = render(missed, rackOf([SAM, RILEY, ...more]));
    const only = cds(markup)[0];
    expect(only).toBeDefined();
    if (!only) return;
    const region = decode(regionOf(markup, only));
    const faces = [...new Set([...region.matchAll(/face-(\d)\.jpg/g)].map((match) => match[1]))].sort();
    expect(faces).toHaveLength(3);
    expect(faces).toEqual(expect.arrayContaining(["1", "2"]));
  });

  it("show the answerer's avatar", () => {
    const markup = render(missed, rackOf([ALEX]));
    const only = cds(markup)[0];
    expect(only ? decode(regionOf(markup, only)) : "").toContain("face-3.jpg");
  });

  it("are named for screen readers like \"Mr. Brightside by The Killers, Sam, new\"", () => {
    const markup = render(missed, rackOf([SAM]));
    expect(cds(markup)[0]?.attrs["aria-label"]).toBe("Mr. Brightside by The Killers, Sam, new");
  });

  it("show the \"E\" badge for an explicit song only", () => {
    const explicit = { ...ALEX, explicit: true, viewed: false };
    const markup = render(missed, rackOf([explicit, { ...SAM, trackId: "T-CLEAN" }]));
    const [first, second] = cds(markup);
    expect(first && regionOf(markup, first)).toContain("Explicit");
    expect(second && regionOf(markup, second)).not.toContain("Explicit");
  });

  it("cut a long title off with an ellipsis instead of wrapping", () => {
    const long = { ...SAM, title: "A very long song title that goes on and on and on" };
    const markup = render(missed, rackOf([long]));
    const only = cds(markup)[0];
    expect(only ? textOf(markup, only) : "").toContain(long.title);
    expect(only ? classesIn(markup, only).filter((name) => /(^|:)(truncate|line-clamp-\d)$/.test(name)) : []).not.toEqual([]);
  });
});

describe("the play button", () => {
  it("says how many are new: \"Play the N new ones\"", () => {
    const fresh = [SAM, rackAnswer("x", { trackId: "T-X" }), rackAnswer("y", { trackId: "T-Y" }), ALEX];
    const buttons = playButtons(render(missed, rackOf(fresh)));
    expect(buttons.map((tag) => textOf(render(missed, rackOf(fresh)), tag))).toEqual(["Play the 3 new ones"]);
  });

  it("says \"Play the new one\" when exactly one is new", () => {
    const markup = render(missed, rackOf([SAM, ALEX]));
    expect(playButtons(markup).map((tag) => textOf(markup, tag))).toEqual(["Play the new one"]);
  });

  it("says \"Play all\" when nothing is new (yours isn't)", () => {
    const markup = render(answeredOpen, rackOf([RILEY, ALEX, YOURS]));
    expect(playButtons(markup).map((tag) => textOf(markup, tag))).toEqual(["Play all"]);
  });

  it("is the one lilac primary button of the view, and is absent with no answers", () => {
    const markup = render(answeredOpen, rackOf(FULL));
    const [button] = playButtons(markup);
    expect(button, "the play button").toBeDefined();
    expect(button?.attrs.class).toMatch(/bg-lilac/);
    expect(playButtons(render(missed, rackOf([])))).toEqual([]);
  });
});

describe("empty and failed racks", () => {
  it("open and only yours: your CD, and \"Nobody else has answered yet. Pull down to check again.\"", () => {
    const markup = render(answeredOpen, rackOf([YOURS]));
    expect(cdSummary(markup).map((one) => one.state)).toEqual(["mine"]);
    expect(words(markup)).toContain(ALONE);
    expect(words(markup)).not.toContain(NOBODY);
  });

  it("doesn't say nobody else has answered when someone has", () => {
    const markup = render(answeredOpen, rackOf([YOURS, SAM]));
    expect(cds(markup)).toHaveLength(2);
    expect(words(markup)).not.toContain(ALONE);
  });

  it("closed with no answers at all: no CDs and \"Nobody answered this one.\"", () => {
    const markup = render(missed, rackOf([]));
    expect(cds(markup)).toEqual([]);
    expect(words(markup)).toContain(NOBODY);
    expect(words(markup)).not.toContain(ALONE);
    expect(words(markup)).not.toContain(SOON);
  });

  it("when the answers can't be loaded: \"Couldn’t load the answers. Pull down to try again.\" in place of the rack, the rest of the view staying", () => {
    for (const [mix, view] of [
      [missed, "You missed this one."],
      [answeredOpen, "Your answer"],
    ] as const) {
      const markup = render(mix, ERRORED);
      const text = words(markup);
      expect(text).toContain(UNLOADED);
      expect(text).toContain(view);
      expect(text).toContain(PROMPT.prompt);
      expect(text).not.toContain(SOON);
      expect(cds(markup)).toEqual([]);
      expect(playButtons(markup)).toEqual([]);
    }
  });
});

describe("where the rack sits", () => {
  it("in the answered view the rack comes before \"Your answer\", which still shows your song and caption editing", () => {
    const markup = render(answeredOpen, rackOf(FULL));
    const text = words(markup);
    const rack = part(markup, "rack")[0];
    expect(rack).toBeDefined();
    if (!rack) return;
    expect(wordsBefore(markup, rack.start)).toBeLessThan(text.indexOf("Your answer"));
    expect(wordsBefore(markup, closeOf(markup, rack))).toBeLessThanOrEqual(text.indexOf("Your answer"));
    expect(text).toContain("Mr. Brightside");
    expect(text).toContain("Windows down, volume up");
    expect(text).toContain("Edit caption");
  });

  it("in the missed view \"You missed this one.\" stays above the rack", () => {
    const markup = render(missed, rackOf(FULL));
    const rack = part(markup, "rack")[0];
    expect(rack).toBeDefined();
    if (!rack) return;
    expect(words(markup).indexOf("You missed this one.")).toBeGreaterThan(-1);
    expect(words(markup).indexOf("You missed this one.")).toBeLessThan(wordsBefore(markup, rack.start) + 1);
  });
});
