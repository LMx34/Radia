// What the Midweek Mix pop-out shows under its top bar (MixPanel in
// src/features/mix/panel.tsx), rendered to markup for each loaded mix:
// - "error" and "empty" show one line and nothing else;
// - otherwise the prompt is pinned at the top (data-part="prompt"), with when
//   it closes, and mixView picks the view from the prompt, your answer and
//   mix.now: "answer" (who has answered, search, the caption box and Submit),
//   "answered" (your song and caption) or "missed".
// Gestures, sizes, the keyboard and the clock ticking over are checked by
// hand in a browser; these check what the markup shows.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LoadedMix } from "@/features/mix/load";
import { MixPanel } from "@/features/mix/panel";
import {
  answerer,
  answerRow,
  COVER,
  FRIDAY_MORNING,
  PROMPT,
  songData,
  WEDNESDAY_NOON,
} from "./answer-kit";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));
// Outside Next.js there's no router, so its hooks are stood in for.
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

afterEach(() => {
  vi.useRealTimers();
});

const render = (mix: LoadedMix) => renderToStaticMarkup(createElement(MixPanel, { mix }));

type Ready = Extract<LoadedMix, { status: "ready" }>;
const ready = (changes: Partial<Ready> = {}): LoadedMix => ({
  status: "ready",
  prompt: PROMPT,
  answer: null,
  answerers: [],
  now: WEDNESDAY_NOON,
  ...changes,
});

// Six of your people, earliest answer first, each with a photo (face-N.jpg).
const SIX = [
  answerer(1, "Alex"),
  answerer(2, "Sam"),
  answerer(3, "Riley"),
  answerer(4, "Jordan"),
  answerer(5, "Casey"),
  answerer(6, "Morgan"),
];

const SUBMIT = "Submit · this one’s final";
const AFTERWARDS = "You can still edit your caption afterwards.";
const CAPTION_LABEL = "Why this one? (optional)";
const RACK = "Everyone’s answers will show here soon.";
const MISSED = "You missed this one.";
const EMPTY = "The first Midweek Mix drops on Tuesday";
const ERROR = "Couldn’t load the Midweek Mix. Close it and try again.";
const FIRST = "Be the first to answer.";
const SIX_LINE = "Alex, Sam and 4 others have answered. Answer to see their picks.";

// Every kind of loaded mix, by name.
const VIEWS = {
  error: { status: "error" },
  empty: { status: "empty" },
  answer: ready({ answerers: SIX }),
  "answer, nobody yet": ready(),
  "answered, open": ready({ answer: answerRow(), answerers: SIX }),
  "answered, no caption": ready({ answer: answerRow({ caption: null }), answerers: SIX }),
  "answered, closed": ready({ answer: answerRow(), answerers: SIX, now: FRIDAY_MORNING }),
  missed: ready({ answerers: SIX, now: FRIDAY_MORNING }),
} satisfies Record<string, LoadedMix>;
type ViewName = keyof typeof VIEWS;
const ALL = Object.keys(VIEWS) as ViewName[];
const ANSWERING: ViewName[] = ["answer", "answer, nobody yet"];
const ANSWERED: ViewName[] = ["answered, open", "answered, no caption", "answered, closed"];
const READY: ViewName[] = [...ANSWERING, ...ANSWERED, "missed"];
const except = (...names: ViewName[]) => ALL.filter((name) => !names.includes(name));

// --- Reading the markup -----------------------------------------------------

type Tag = { name: string; attrs: Record<string, string>; start: number; end: number; selfClosing: boolean };

const decode = (text: string) =>
  text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

// Every opening tag in the markup, with its attributes, in order.
function tagsOf(markup: string): Tag[] {
  const found: Tag[] = [];
  const opening = /<([a-zA-Z][\w-]*)((?:\s+[\w:.-]+(?:="[^"]*")?)*)\s*(\/?)>/g;
  for (let match = opening.exec(markup); match; match = opening.exec(markup)) {
    const attrs = Object.fromEntries([...match[2].matchAll(/([\w:.-]+)="([^"]*)"/g)].map(([, key, value]) => [key, decode(value)]));
    found.push({ name: match[1], attrs, start: match.index, end: opening.lastIndex, selfClosing: match[3] === "/" });
  }
  return found;
}

const classesOf = (tag: Tag) => (tag.attrs.class ?? "").split(/\s+/).filter(Boolean);

// Where an element's closing tag starts (its own end if it has none).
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

// The words in some markup, as read: tags become spaces, spaces collapse.
const words = (markup: string) =>
  decode(markup.replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

// The words inside one element.
const textOf = (markup: string, tag: Tag) => words(markup.slice(tag.end, closeOf(markup, tag)));

// The tags inside one element, and the element itself.
const tagsWithin = (markup: string, tag: Tag) => {
  const close = closeOf(markup, tag);
  return tagsOf(markup).filter((other) => other.start >= tag.start && other.start < close);
};

// What a screen reader calls a control: its aria-label, the elements named
// by aria-labelledby, a <label for> it, or a <label> around it.
function nameOf(markup: string, control: Tag): string {
  const all = tagsOf(markup);
  if (control.attrs["aria-label"]) return control.attrs["aria-label"].trim();
  if (control.attrs["aria-labelledby"]) {
    return control.attrs["aria-labelledby"]
      .split(/\s+/)
      .map((id) => all.find((tag) => tag.attrs.id === id))
      .map((tag) => (tag ? textOf(markup, tag) : ""))
      .join(" ")
      .trim();
  }
  const id = control.attrs.id;
  const labelFor = id ? all.find((tag) => tag.name === "label" && tag.attrs.for === id) : undefined;
  if (labelFor) return textOf(markup, labelFor);
  const around = all.filter((tag) => tag.name === "label" && tag.start < control.start && closeOf(markup, tag) > control.start).at(-1);
  return around ? textOf(markup, around) : "";
}

// The panel's outermost element, which names the view. React puts what it
// hoists for the page's <head> (such as <link rel="preload"> for images)
// before it, so those are passed over.
const HOISTED = new Set(["link", "meta", "title", "style", "script", "base"]);
const viewOf = (markup: string) => tagsOf(markup).find((tag) => !HOISTED.has(tag.name))?.attrs["data-view"];

const promptParts = (markup: string) => tagsOf(markup).filter((tag) => tag.attrs["data-part"] === "prompt");
const searchBoxes = (markup: string) => tagsOf(markup).filter((tag) => tag.name === "input" && tag.attrs.type === "search");
const buttonsNamed = (markup: string, name: string) =>
  tagsOf(markup).filter((tag) => tag.name === "button" && (textOf(markup, tag) === name || tag.attrs["aria-label"] === name));
// Text boxes you type into (not search, and not hidden fields or buttons).
const NOT_TYPED = new Set(["hidden", "search", "submit", "button", "checkbox", "radio", "image", "reset", "file"]);
const typingBoxes = (markup: string) =>
  tagsOf(markup).filter((tag) => tag.name === "textarea" || (tag.name === "input" && !NOT_TYPED.has(tag.attrs.type ?? "text")));

// Whether the markup shows these words, or a button called this.
const shows = (markup: string, text: string) => words(markup).includes(text) || buttonsNamed(markup, text).length > 0;

// Where a tag starts, counted in the words before it, to compare with
// words(markup).indexOf(…).
const wordsBefore = (markup: string, tag: Tag) => words(markup.slice(0, tag.start)).length;

// Whether the markup has this address, as it is or encoded inside another.
const hasAddress = (markup: string, address: string) =>
  decode(markup).includes(address) || decode(markup).includes(encodeURIComponent(address));

// --- The tests --------------------------------------------------------------

describe("the view", () => {
  it.each([
    ["error", "error"],
    ["empty", "empty"],
    ["answer", "answer"],
    ["answer, nobody yet", "answer"],
    ["answered, open", "answered"],
    ["answered, no caption", "answered"],
    ["answered, closed", "answered"],
    ["missed", "missed"],
  ] as const)("%s: is named \"%s\" by data-view on the panel's outermost element", (name, view) => {
    expect(viewOf(render(VIEWS[name]))).toBe(view);
  });

  it("is chosen by mix.now (the server's clock), not the device's own clock, when first shown", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FRIDAY_MORNING);
    const markup = render(ready({ now: WEDNESDAY_NOON }));
    expect(viewOf(markup)).toBe("answer");
    const part = promptParts(markup)[0];
    expect(part ? textOf(markup, part) : "").toContain("Submissions close Thursday night 11:59pm");
  });
});

describe("the error", () => {
  it("says only \"Couldn’t load the Midweek Mix. Close it and try again.\"", () => {
    const markup = render(VIEWS.error);
    expect(words(markup)).toBe(ERROR);
  });

  it("is never the empty state or a half-loaded view", () => {
    const markup = render(VIEWS.error);
    expect(viewOf(markup)).toBe("error");
    expect(words(markup)).not.toContain(EMPTY);
    expect(promptParts(markup)).toEqual([]);
    expect(searchBoxes(markup)).toEqual([]);
    expect(buttonsNamed(markup, SUBMIT)).toEqual([]);
  });
});

describe("the empty state (no prompt yet)", () => {
  it("says only \"The first Midweek Mix drops on Tuesday\"", () => {
    const markup = render(VIEWS.empty);
    expect(words(markup)).toBe(EMPTY);
  });

  it("has no prompt card, no search, no \"Be the first to answer.\" and no \"You missed this one.\"", () => {
    const markup = render(VIEWS.empty);
    expect(viewOf(markup)).toBe("empty");
    expect(promptParts(markup)).toEqual([]);
    expect(searchBoxes(markup)).toEqual([]);
    expect(words(markup)).not.toContain(FIRST);
    expect(words(markup)).not.toContain(MISSED);
    expect(words(markup)).not.toContain(ERROR);
  });
});

describe("the pinned prompt", () => {
  it.each([
    ["answer", "Submissions close Thursday night 11:59pm"],
    ["answer, nobody yet", "Submissions close Thursday night 11:59pm"],
    ["answered, open", "Submissions close Thursday night 11:59pm"],
    ["answered, no caption", "Submissions close Thursday night 11:59pm"],
    ["answered, closed", "Closed"],
    ["missed", "Closed"],
  ] as const)("%s: is one data-part=\"prompt\" element holding the prompt and \"%s\"", (name, closes) => {
    const markup = render(VIEWS[name]);
    const parts = promptParts(markup);
    expect(parts).toHaveLength(1);
    const text = parts[0] ? textOf(markup, parts[0]) : "";
    expect(text).toContain(PROMPT.prompt);
    expect(text).toContain(closes);
    expect(text).not.toContain(closes === "Closed" ? "Submissions close" : "Closed");
  });

  it.each(["answer", "answer, nobody yet", "answered, open", "answered, no caption"] as const)(
    "%s: makes the deadline stand out while it's open: the mix's accent and semibold, with a clock",
    (name) => {
      const markup = render(VIEWS[name]);
      const deadline = markup.match(/<p data-part="deadline" class="([^"]*)">([\s\S]*?)<\/p>/);
      expect(deadline, "the deadline line").not.toBeNull();
      expect(deadline?.[1].split(/\s+/)).toEqual(expect.arrayContaining(["text-mix-accent", "font-semibold"]));
      expect(deadline?.[2]).toMatch(/^<svg[^>]*aria-hidden="true"/);
      expect(words(deadline?.[2] ?? "")).toBe("Submissions close Thursday night 11:59pm");
    },
  );

  it.each(["answered, closed", "missed"] as const)("%s: says a quiet \"Closed\" once it has closed, with no deadline line", (name) => {
    expect(render(VIEWS[name])).not.toContain('data-part="deadline"');
  });

  it.each(READY)("%s: has the caps label \"This week’s prompt\" above the prompt", (name) => {
    const text = words(render(VIEWS[name]));
    expect(text).toContain("This week’s prompt");
    expect(text.indexOf("This week’s prompt")).toBeLessThan(text.indexOf(PROMPT.prompt));
  });

  it("shows a long prompt in full, never cut off", () => {
    const long =
      "A song you would play on a long drive through the hills at dusk, windows down, with the people you love most asleep in the back seat and nowhere you need to be until Monday";
    const markup = render(ready({ prompt: { ...PROMPT, prompt: long } }));
    const part = promptParts(markup)[0];
    expect(part, "the prompt card").toBeDefined();
    if (!part) return;
    expect(textOf(markup, part)).toContain(long);
    const cutting = tagsWithin(markup, part)
      .flatMap(classesOf)
      .filter((name) => /(^|:)truncate$/.test(name) || /(^|:)line-clamp-(?!none$)/.test(name));
    expect(cutting).toEqual([]);
  });
});

describe("each text appears in its own views only", () => {
  const rows: [text: string, shownIn: ViewName[], notIn: ViewName[]][] = [
    ["This week’s prompt", READY, ["error", "empty"]],
    [PROMPT.prompt, READY, ["error", "empty"]],
    ["Submissions close Thursday night 11:59pm", ["answer", "answer, nobody yet", "answered, open", "answered, no caption"], except("answer", "answer, nobody yet", "answered, open", "answered, no caption")],
    ["Closed", ["answered, closed", "missed"], except("answered, closed", "missed")],
    [SIX_LINE, ["answer"], except("answer")],
    [FIRST, ["answer, nobody yet"], except("answer, nobody yet")],
    [CAPTION_LABEL, ANSWERING, ["missed", "error", "empty"]],
    [SUBMIT, ANSWERING, except(...ANSWERING)],
    [AFTERWARDS, ANSWERING, except(...ANSWERING)],
    ["Edit caption", ["answered, open", "answered, closed"], except("answered, open", "answered, closed")],
    ["Add caption", ["answered, no caption"], except("answered, no caption")],
    [RACK, [...ANSWERED, "missed"], [...ANSWERING, "error", "empty"]],
    [MISSED, ["missed"], except("missed")],
    [EMPTY, ["empty"], except("empty")],
    [ERROR, ["error"], except("error")],
  ];

  it.each(rows)("%s", (text, shownIn, notIn) => {
    for (const name of shownIn) expect(shows(render(VIEWS[name]), text), `shown in ${name}`).toBe(true);
    for (const name of notIn) expect(shows(render(VIEWS[name]), text), `not shown in ${name}`).toBe(false);
  });
});

describe("answering (open, and you haven't answered)", () => {
  it("names who has answered, under the prompt: one, three, or the first two and how many more", () => {
    const cases: [ReturnType<typeof answerer>[], string][] = [
      [SIX.slice(0, 1), "Alex has answered. Answer to see their pick."],
      [SIX.slice(0, 3), "Alex, Sam and Riley have answered. Answer to see their picks."],
      [SIX, SIX_LINE],
    ];
    for (const [answerers, line] of cases) {
      const markup = render(ready({ answerers }));
      const text = words(markup);
      expect(text, line).toContain(line);
      expect(text.indexOf(PROMPT.prompt)).toBeLessThan(text.indexOf(line));
    }
  });

  it("shows at most five avatars, earliest answer first", () => {
    const markup = render(VIEWS.answer);
    const positions = [1, 2, 3, 4, 5].map((n) => decode(markup).indexOf(`face-${n}.jpg`));
    for (const [index, position] of positions.entries()) expect(position, `face-${index + 1}.jpg`).toBeGreaterThan(-1);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(decode(markup)).not.toContain("face-6.jpg");
  });

  it("shows someone with no photo without a broken picture", () => {
    const markup = render(ready({ answerers: [answerer(1, "Alex"), answerer(2, "Sam", false)] }));
    expect(words(markup)).toContain("Alex and Sam have answered. Answer to see their picks.");
    expect(decode(markup)).toContain("face-1.jpg");
    expect(markup).not.toMatch(/\/api\/avatars\/(null|undefined)\b/);
    expect(markup).not.toContain('src=""');
  });

  it("has one search box, labelled \"Your answer\", with \"Song or artist\" inside it", () => {
    const markup = render(VIEWS.answer);
    const boxes = searchBoxes(markup);
    expect(boxes).toHaveLength(1);
    const box = boxes[0];
    if (!box) return;
    expect(nameOf(markup, box)).toBe("Your answer");
    expect(box.attrs.placeholder).toBe("Song or artist");
  });

  it("has the caption box, Submit and the line under it at the bottom, after the search", () => {
    const markup = render(VIEWS.answer);
    const text = words(markup);
    const search = searchBoxes(markup)[0];
    const caption = typingBoxes(markup).find((box) => nameOf(markup, box) === CAPTION_LABEL);
    const submit = buttonsNamed(markup, SUBMIT)[0];
    expect(search, "the search box").toBeDefined();
    expect(caption, `a text box labelled "${CAPTION_LABEL}"`).toBeDefined();
    expect(submit, "the Submit button").toBeDefined();
    if (!search || !caption || !submit) return;
    expect(text).toContain(SIX_LINE);
    expect(text).toContain(AFTERWARDS);
    expect(search.start).toBeLessThan(caption.start);
    expect(caption.start).toBeLessThan(submit.start);
    expect(wordsBefore(markup, submit)).toBeLessThan(text.indexOf(AFTERWARDS));
    expect(text.indexOf(SIX_LINE)).toBeLessThan(wordsBefore(markup, search));
  });

  it("can't be submitted until a song is selected: Submit starts disabled", () => {
    const markup = render(VIEWS.answer);
    const submit = buttonsNamed(markup, SUBMIT);
    expect(submit).toHaveLength(1);
    expect(submit[0]?.attrs).toHaveProperty("disabled");
  });

  it("is the only view with a search box", () => {
    for (const name of ANSWERING) expect(searchBoxes(render(VIEWS[name])), name).toHaveLength(1);
    for (const name of except(...ANSWERING)) expect(searchBoxes(render(VIEWS[name])), name).toEqual([]);
  });
});

describe("your answer (you've answered, open or closed)", () => {
  it("shows \"Your answer\", then your song (cover, title, artist) and your caption with no quotation marks, under the prompt", () => {
    const markup = render(VIEWS["answered, open"]);
    const text = words(markup);
    expect(text).toContain("Your answer");
    expect(text).toContain("Mr. Brightside");
    expect(text).toContain("The Killers");
    expect(text).toContain("Windows down, volume up");
    expect(text).not.toMatch(/[“"‘']Windows down, volume up|Windows down, volume up[”"’']/);
    expect(hasAddress(markup, COVER)).toBe(true);
    expect(text.indexOf(PROMPT.prompt)).toBeLessThan(text.indexOf("Your answer"));
    expect(text.indexOf("Your answer")).toBeLessThan(text.indexOf("Mr. Brightside"));
    expect(text.indexOf("Mr. Brightside")).toBeLessThan(text.indexOf("Windows down, volume up"));
  });

  it("shows the rack's placeholder below your answer", () => {
    const text = words(render(VIEWS["answered, open"]));
    expect(text).toContain(RACK);
    expect(text.indexOf("Windows down, volume up")).toBeLessThan(text.indexOf(RACK));
  });

  it("marks an explicit song with the \"E\" badge", () => {
    const markup = render(ready({ answer: answerRow({ music: songData({ explicit: true }) }) }));
    expect(viewOf(markup)).toBe("answered");
    expect(markup).toContain("Explicit");
  });

  it("has no badge for a song that isn't explicit", () => {
    const markup = render(ready({ answer: answerRow({ music: songData({ explicit: false }) }) }));
    expect(viewOf(markup)).toBe("answered");
    expect(words(markup)).toContain("Mr. Brightside");
    expect(markup).not.toContain("Explicit");
  });

  it("offers \"Edit caption\" as a button when you wrote a caption, even after the mix has closed", () => {
    for (const name of ["answered, open", "answered, closed"] as const) {
      const markup = render(VIEWS[name]);
      expect(buttonsNamed(markup, "Edit caption"), name).toHaveLength(1);
      expect(buttonsNamed(markup, "Add caption"), name).toEqual([]);
    }
  });

  it("offers \"Add caption\" as a button, and shows no caption, when you didn't write one", () => {
    const markup = render(VIEWS["answered, no caption"]);
    expect(buttonsNamed(markup, "Add caption")).toHaveLength(1);
    expect(buttonsNamed(markup, "Edit caption")).toEqual([]);
    expect(words(markup)).not.toContain("Windows down, volume up");
  });

  it("has no search, no Submit and no way to change the song", () => {
    for (const name of ANSWERED) {
      const markup = render(VIEWS[name]);
      expect(viewOf(markup), name).toBe("answered");
      expect(searchBoxes(markup), name).toEqual([]);
      expect(buttonsNamed(markup, SUBMIT), name).toEqual([]);
      expect(words(markup), name).not.toContain(SUBMIT);
    }
  });
});

describe("closed, and you didn't answer", () => {
  it("says \"You missed this one.\" with the rack's placeholder, under the prompt marked \"Closed\"", () => {
    const markup = render(VIEWS.missed);
    const text = words(markup);
    expect(text).toContain(MISSED);
    expect(text).toContain(RACK);
    expect(text.indexOf(PROMPT.prompt)).toBeLessThan(text.indexOf(MISSED));
    expect(text.indexOf(PROMPT.prompt)).toBeLessThan(text.indexOf(RACK));
    const part = promptParts(markup)[0];
    expect(part ? textOf(markup, part) : "").toContain("Closed");
  });

  it("has no search, no caption box, no Submit and no other way to answer", () => {
    const markup = render(VIEWS.missed);
    expect(viewOf(markup)).toBe("missed");
    expect(searchBoxes(markup)).toEqual([]);
    expect(typingBoxes(markup)).toEqual([]);
    expect(buttonsNamed(markup, SUBMIT)).toEqual([]);
    expect(buttonsNamed(markup, "Add caption")).toEqual([]);
    expect(buttonsNamed(markup, "Edit caption")).toEqual([]);
  });
});
