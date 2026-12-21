// GIF comments in a Midweek Mix story (PlayerView, opened through MixPanel),
// rendered to markup:
// - the answer's comment box has a "GIF" pill (<button data-part="gif-pill">);
// - a posted GIF shows after the comment's words, as an
//   <img data-part="comment-gif"> inside a <picture>: the playing GIF, with a
//   still frame for "reduce motion", its GIPHY title as its alt text (or
//   "GIF"), its width and height from gifSize, and no referrer;
// - comments without a GIF show no picture.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LoadedMix } from "@/features/mix/load";
import type { LoadedRack, RackComment } from "@/features/mix/load-rack";
import { MixPanel } from "@/features/mix/panel";
import type { CommentGif } from "@/lib/gifs";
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
// Nothing reaches GIPHY.
vi.mock("@/features/gifs/actions", () => ({
  findGifs: vi.fn(async () => ({ gifs: [] })),
}));

const YOU = { id: testUser.id, name: "Test Person", photo: null };
const YOURS = rackAnswer("you", { userId: testUser.id, name: "Test Person", trackId: "T-MINE", createdAt: at(4), mine: true });
const SAM = rackAnswer("sam", { userId: "user-sam", name: "Sam", trackId: "T-SAM", createdAt: at(2), albumArt: COVER });

const DANCE: CommentGif = { id: "3o7TKtnuHOHHUjR38Y", title: "Dance Party GIF", width: 480, height: 270 };
const UNTITLED: CommentGif = { id: "xT9IgG50Fb7Mi0prBC", title: null, width: 300, height: 600 };

const comment = (id: string, name: string, body: string, hour: number, gif: CommentGif | null = null): RackComment => ({
  id,
  answerId: SAM.id,
  authorId: `user-${name.toLowerCase()}`,
  name,
  photo: null,
  body,
  postedAt: at(hour),
  parentId: null,
  gif,
});

const WITH_WORDS = comment("c-riley", "Riley", "no shot you picked this again", 5, DANCE);
const GIF_ONLY = comment("c-casey", "Casey", "", 6, UNTITLED);
const PLAIN = comment("c-jordan", "Jordan", "the album art goes hard", 7);

function storyOfSam(comments: RackComment[]) {
  const mix: LoadedMix = { status: "ready", prompt: PROMPT, answer: answerRow(), answerers: [], now: WEDNESDAY_NOON };
  const rack: LoadedRack = { status: "ready", answers: [YOURS, SAM], comments, likes: [], you: YOU, now: WEDNESDAY_NOON };
  const markup = renderToStaticMarkup(createElement(MixPanel, { mix, rack, person: "user-sam" }));
  expect(markup.indexOf('data-part="player"'), "the stories are showing").toBeGreaterThan(-1);
  return markup;
}

function attributes(tag: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const match of tag.matchAll(/([a-zA-Z-:]+)="([^"]*)"/g)) {
    found[match[1]!.toLowerCase()] = match[2]!.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
  }
  return found;
}

function postedGifs(markup: string) {
  return [...markup.matchAll(/<img\b[^>]*data-part="comment-gif"[^>]*>/g)].map((match) => {
    const where = match.index ?? 0;
    const open = markup.lastIndexOf("<picture", where);
    const close = markup.lastIndexOf("</picture>", where);
    const sources =
      open > -1 && open > close ? [...markup.slice(open, where).matchAll(/<source\b[^>]*>/g)].map((source) => attributes(source[0])) : null;
    return { at: where, img: attributes(match[0]), sources };
  });
}

describe("GIFs in a story's comments", () => {
  it("has a GIF pill in the answer's comment box", () => {
    const markup = storyOfSam([PLAIN]);
    const box = markup.match(/<form\b[^>]*data-comment-box[^>]*>([\s\S]*?)<\/form>/)?.[1] ?? "";
    expect(box, "the comment box").not.toBe("");
    expect(box).toMatch(/<button\b[^>]*data-part="gif-pill"[^>]*>[\s\S]*?GIF[\s\S]*?<\/button>/);
  });

  it("shows a posted GIF playing inside a <picture>, with a still frame for “reduce motion”", () => {
    const [gif] = postedGifs(storyOfSam([WITH_WORDS]));
    expect(gif, "the posted GIF").toBeDefined();
    expect(gif!.img.src).toBe(`https://media.giphy.com/media/${DANCE.id}/200w.gif`);
    expect(gif!.sources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          media: "(prefers-reduced-motion: reduce)",
          srcset: `https://media.giphy.com/media/${DANCE.id}/200w_s.gif`,
        }),
      ]),
    );
  });

  it("gives each GIF its title as its description (or “GIF”), its size from gifSize, and no referrer", () => {
    const gifs = postedGifs(storyOfSam([WITH_WORDS, GIF_ONLY]));
    expect(gifs.map((gif) => ({ alt: gif.img.alt, width: gif.img.width, height: gif.img.height, referrer: gif.img.referrerpolicy }))).toEqual([
      { alt: "Dance Party GIF", width: "200", height: "113", referrer: "no-referrer" },
      { alt: "GIF", width: "200", height: "400", referrer: "no-referrer" },
    ]);
  });

  it("shows the words first, then the GIF", () => {
    const markup = storyOfSam([WITH_WORDS]);
    const [gif] = postedGifs(markup);
    expect(gif, "the posted GIF").toBeDefined();
    expect(markup.indexOf(WITH_WORDS.body)).toBeGreaterThan(-1);
    expect(markup.indexOf(WITH_WORDS.body)).toBeLessThan(gif!.at);
  });

  it("shows no picture for a comment without a GIF, beside one with a GIF", () => {
    const markup = storyOfSam([WITH_WORDS, PLAIN]);
    expect(postedGifs(markup)).toHaveLength(1);
    const plainAt = markup.indexOf(PLAIN.body);
    const rileyAt = markup.indexOf(WITH_WORDS.body);
    expect(plainAt).toBeGreaterThan(-1);
    // Oldest first: Riley's (5am) comes before Jordan's (7am).
    expect(rileyAt).toBeLessThan(plainAt);
    expect(markup.slice(plainAt)).not.toMatch(/<picture|data-part="comment-gif"/);
  });
});
