// Replies on Midweek Mix comments, in a story (PlayerView, opened through
// MixPanel), rendered to markup:
// - a small "Reply" (<button data-part="reply">) under every comment;
// - a comment with replies has "View 1 reply" / "View N replies" (<button
//   data-part="view-replies">), counting only the replies there are, with
//   the replies hidden until it's tapped;
// - comments with no replies have neither, and nothing can be deleted.
// Tapping (reply mode, showing the replies) is in story-replies-taps.test.ts.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LoadedMix } from "@/features/mix/load";
import type { LoadedRack, RackComment } from "@/features/mix/load-rack";
import { MixPanel } from "@/features/mix/panel";
import { answerRow, COVER, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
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

const YOU = { id: testUser.id, name: "Test Person", photo: null };
const YOURS = rackAnswer("you", { userId: testUser.id, name: "Test Person", trackId: "T-MINE", createdAt: at(4), mine: true });
const SAM = rackAnswer("sam", { userId: "user-sam", name: "Sam", trackId: "T-SAM", createdAt: at(2), albumArt: COVER });
const ALEX = rackAnswer("alex", { userId: "user-alex", name: "Alex", trackId: "T-ALEX", createdAt: at(1), viewed: true });

const comment = (id: string, answerId: string, name: string, body: string, hour: number, parentId: string | null = null): RackComment => ({
  id,
  answerId,
  authorId: `user-${name.toLowerCase()}`,
  name,
  photo: null,
  body,
  postedAt: at(hour),
  parentId,
  gif: null,
});

// On Sam's answer: Riley's comment with two replies, and Casey's with one.
const ON_SAM = [
  comment("c-riley", SAM.id, "Riley", "no shot you picked this again", 5),
  comment("c-casey", SAM.id, "Casey", "the album art goes hard", 6),
  comment("r-alex", SAM.id, "Alex", "he always does this", 7, "c-riley"),
  comment("r-jordan", SAM.id, "Jordan", "iconic behaviour", 8, "c-riley"),
  comment("r-you", SAM.id, "Test Person", "agreed, it's so good", 9, "c-casey"),
];

function storyAt(person: string, comments: RackComment[]) {
  const mix: LoadedMix = { status: "ready", prompt: PROMPT, answer: answerRow(), answerers: [], now: WEDNESDAY_NOON };
  const rack: LoadedRack = { status: "ready", answers: [YOURS, SAM, ALEX], comments, likes: [], you: YOU, now: WEDNESDAY_NOON };
  const markup = renderToStaticMarkup(createElement(MixPanel, { mix, rack, person }));
  expect(markup.indexOf('data-part="player"'), "the stories are showing").toBeGreaterThan(-1);
  return markup;
}

const words = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

// The markup without anything hidden from sight (a hidden attribute, the
// "hidden" class or display: none) or anything inside it.
function shown(markup: string): string {
  let result = markup;
  for (;;) {
    const match = /<([a-z0-9]+)\b(?=[^>]*(?:\shidden(?:=""|\s|>|\/)|class="(?:[^"]*\s)?hidden(?:\s[^"]*)?"|style="[^"]*display:\s*none))[^>]*>/.exec(result);
    if (!match) return result;
    const tag = match[1];
    let depth = 0;
    const pattern = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
    pattern.lastIndex = match.index;
    let end = result.length;
    for (let found = pattern.exec(result); found; found = pattern.exec(result)) {
      if (!found[0].endsWith("/>")) depth += found[1] ? -1 : 1;
      if (depth === 0) {
        end = found.index + found[0].length;
        break;
      }
    }
    result = result.slice(0, match.index) + result.slice(end);
  }
}

// Each <button data-part="name">'s words, in order (shown ones only).
function buttons(markup: string, name: string): string[] {
  const found: string[] = [];
  const pattern = new RegExp(`<button\\b(?=[^>]*data-part="${name}")[^>]*>([\\s\\S]*?)</button>`, "g");
  for (const match of shown(markup).matchAll(pattern)) found.push(words(match[1] ?? ""));
  return found;
}

describe("replies in a story", () => {
  it("has a Reply under every comment, and nothing to delete them with", () => {
    const markup = storyAt("user-sam", ON_SAM);
    expect(buttons(markup, "reply")).toEqual(["Reply", "Reply"]);
    expect(markup).not.toMatch(/aria-label="Delete/);
  });

  it("hides each comment's replies behind “View N replies”, under that comment", () => {
    const markup = storyAt("user-sam", ON_SAM);
    expect(buttons(markup, "view-replies").map((text) => text.match(/View \d+ repl(y|ies)/)?.[0])).toEqual([
      "View 2 replies",
      "View 1 reply",
    ]);
    const visible = words(shown(markup));
    for (const body of ["he always does this", "iconic behaviour", "agreed, it's so good"]) expect(visible).not.toContain(body);
    const page = shown(markup);
    const [first, second] = [...page.matchAll(/data-part="view-replies"/g)].map((match) => match.index ?? -1);
    expect(first).toBeGreaterThan(page.indexOf("no shot you picked this again"));
    expect(first).toBeLessThan(page.indexOf("the album art goes hard"));
    expect(second).toBeGreaterThan(page.indexOf("the album art goes hard"));
  });

  it("counts only the replies it has (the ones you can see)", () => {
    const markup = storyAt("user-sam", [ON_SAM[0]!, ON_SAM[3]!]);
    expect(buttons(markup, "view-replies").map((text) => text.match(/View \d+ repl(y|ies)/)?.[0])).toEqual(["View 1 reply"]);
  });

  it("comments with no replies have a Reply, and no “View replies” or replies area", () => {
    const markup = storyAt("user-sam", ON_SAM.slice(0, 2));
    expect(buttons(markup, "reply")).toEqual(["Reply", "Reply"]);
    expect(markup).not.toContain('data-part="view-replies"');
    expect(markup).not.toContain('data-part="replies"');
  });

  it("shows only the answer's own comments and replies", () => {
    expect(storyAt("user-alex", ON_SAM)).not.toContain('data-part="reply"');
    const onAlex = [comment("c-on-alex", ALEX.id, "Riley", "nice", 5), comment("r-on-alex", ALEX.id, "Casey", "yes", 6, "c-on-alex")];
    const markup = storyAt("user-alex", [...ON_SAM, ...onAlex]);
    expect(buttons(markup, "reply")).toEqual(["Reply"]);
    expect(buttons(markup, "view-replies").map((text) => text.match(/View \d+ repl(y|ies)/)?.[0])).toEqual(["View 1 reply"]);
  });
});
