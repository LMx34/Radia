// The Midweek Mix's closed wording (Lewis, 20 December 2026: a plain
// "Closed" didn't make the window obvious):
// - closedLabel (src/features/mix/closes.ts): "Closed. The next Midweek Mix
//   opens Tuesday." (prompts always open on a Tuesday);
// - the pinned prompt card (PromptCard in src/features/mix/prompt-card.tsx,
//   at the top of the rack and of answering) shows it in place of "Closed"
//   once the prompt has closed, the same whether you answered or missed it,
//   and the deadline as before while it's open;
// - if you missed it, the missed view's own "You missed this one." line
//   still shows under the card (which doesn't repeat it);
// - the smaller card inside each story shows neither.
// Rendered to markup.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { closedLabel } from "@/features/mix/closes";
import type { LoadedMix } from "@/features/mix/load";
import type { LoadedRack } from "@/features/mix/load-rack";
import { MixPanel } from "@/features/mix/panel";
import { PromptCard } from "@/features/mix/prompt-card";
import { answerRow, SATURDAY_MORNING, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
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

const DEADLINE = "Submissions close Friday night 11:59pm";
const CLOSED = "Closed. The next Midweek Mix opens Tuesday.";
const MISSED = "You missed this one.";

const card = (props: { now: number; inStory?: boolean }) =>
  renderToStaticMarkup(createElement(PromptCard, { prompt: PROMPT, ...props }));

// The words in some markup, as read: tags become spaces, spaces collapse.
const words = (markup: string) =>
  markup
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

// The first element with data-part="prompt": its words and where it ends.
function promptCard(markup: string): { text: string; end: number } {
  const start = markup.search(/<([a-z0-9]+)(?=[^>]*data-part="prompt")[^>]*>/);
  if (start < 0) return { text: "", end: -1 };
  const tag = markup.slice(start).match(/^<([a-z0-9]+)/)?.[1] ?? "";
  const pattern = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
  pattern.lastIndex = start;
  let depth = 0;
  for (let match = pattern.exec(markup); match; match = pattern.exec(markup)) {
    depth += match[1] ? -1 : 1;
    if (depth === 0) {
      const end = match.index + match[0].length;
      return { text: words(markup.slice(start, end)), end };
    }
  }
  return { text: "", end: -1 };
}

describe("closedLabel", () => {
  it("says it's closed, and that the next one opens Tuesday", () => {
    expect(closedLabel()).toBe(CLOSED);
  });
});

describe("the pinned prompt card", () => {
  it("once closed, says \"Closed. The next Midweek Mix opens Tuesday.\" after the prompt, with no deadline", () => {
    const markup = card({ now: SATURDAY_MORNING });
    const text = words(markup);
    expect(text).toContain(PROMPT.prompt);
    expect(text).toContain(CLOSED);
    expect(text.indexOf(CLOSED)).toBeGreaterThan(text.indexOf(PROMPT.prompt));
    expect(text).not.toContain(MISSED);
    expect(text).not.toContain("Submissions close");
    expect(markup).not.toContain('data-part="deadline"');
  });

  it("shows the deadline while it's open, and the closed line only once it has closed", () => {
    const open = card({ now: WEDNESDAY_NOON });
    expect(words(open)).toContain(DEADLINE);
    expect(open).toContain('data-part="deadline"');
    expect(words(open)).not.toContain("The next Midweek Mix opens");
    expect(words(open)).not.toMatch(/\bClosed\b/);
    expect(words(card({ now: SATURDAY_MORNING }))).toContain(CLOSED);
  });
});

describe("the smaller prompt card inside a story", () => {
  it("shows neither the deadline nor the closed line, open or closed", () => {
    for (const now of [WEDNESDAY_NOON, SATURDAY_MORNING]) {
      expect(words(card({ now, inStory: true }))).toBe(`This week’s prompt ${PROMPT.prompt}`);
    }
    // ...while the pinned card does say it has closed.
    expect(words(card({ now: SATURDAY_MORNING }))).toContain(CLOSED);
  });
});

describe("the pinned card in the pop-out", () => {
  const YOU = { id: testUser.id, name: "Test Person", photo: null };
  const SAM = rackAnswer("sam", { userId: "user-sam", name: "Sam", createdAt: at(2) });
  const YOURS = rackAnswer("you", { userId: testUser.id, name: "Test Person", createdAt: at(4), mine: true });
  const rackOf = (answers = [SAM]): LoadedRack => ({ status: "ready", answers, comments: [], likes: [], you: YOU, now: SATURDAY_MORNING });
  const render = (mix: LoadedMix, rack?: LoadedRack) => renderToStaticMarkup(createElement(MixPanel, { mix, rack }));
  const mixAt = (now: number, answered: boolean): LoadedMix => ({
    status: "ready",
    prompt: PROMPT,
    answer: answered ? answerRow() : null,
    answerers: [],
    now,
  });

  it.each([
    ["answered", true, undefined],
    ["answered, with the rack", true, rackOf([SAM, YOURS])],
    ["missed", false, undefined],
    ["missed, with the rack", false, rackOf()],
  ] as const)("once closed, says the same closed line whether you answered or missed it (%s)", (_name, answered, rack) => {
    const { text } = promptCard(render(mixAt(SATURDAY_MORNING, answered), rack));
    expect(text).toContain(PROMPT.prompt);
    expect(text).toContain(CLOSED);
    expect(text).not.toContain(MISSED);
    expect(text).not.toContain("Submissions close");
  });

  it.each([
    ["without the rack", undefined],
    ["with the rack", rackOf()],
  ] as const)("if you missed it, still says \"You missed this one.\" under the card (%s)", (_name, rack) => {
    const markup = render(mixAt(SATURDAY_MORNING, false), rack);
    const { text, end } = promptCard(markup);
    expect(text).toContain(CLOSED);
    expect(end).toBeGreaterThan(-1);
    expect(words(markup.slice(end))).toContain(MISSED);
  });

  it("shows the deadline while it's open, and the closed line once it has closed", () => {
    const open = promptCard(render(mixAt(WEDNESDAY_NOON, true), rackOf([SAM, YOURS]))).text;
    expect(open).toContain(DEADLINE);
    expect(open).not.toContain("The next Midweek Mix opens");
    const closed = promptCard(render(mixAt(SATURDAY_MORNING, true), rackOf([SAM, YOURS]))).text;
    expect(closed).toContain(CLOSED);
  });
});
