// Likes in the Midweek Mix's stories (PlayerView in
// src/features/mix/player-view.tsx, opened through MixPanel), rendered to
// markup:
// - a heart (<button data-part="like"> with aria-pressed and a label such as
//   "Like Sam’s answer") on its own row between the cover (data-part="stage")
//   and the song (data-part="song");
// - beside it, the number of likes you can see (<button
//   data-part="like-count">), not shown at all with none;
// - on your own answer, the heart and count show, but the heart can't be
//   tapped to like it.
// The likes come with the rack (rack.likes), so they're right on first view.
// What tapping does (filling at once, going back with a note if saving
// fails, the "Likes" sheet opening) is checked in a browser; this checks
// the markup.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LoadedMix } from "@/features/mix/load";
import type { LoadedRack, RackLike } from "@/features/mix/load-rack";
import { MixPanel } from "@/features/mix/panel";
import { answerRow, COVER, SATURDAY_MORNING, PROMPT, WEDNESDAY_NOON } from "./answer-kit";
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
const SAM = rackAnswer("sam", { userId: "user-sam", name: "Sam", trackId: "T-SAM", title: "Sam's Song", createdAt: at(2), albumArt: COVER });
const ALEX = rackAnswer("alex", { userId: "user-alex", name: "Alex", trackId: "T-ALEX", createdAt: at(1), viewed: true });

const like = (answerId: string, userId: string, name: string | null, hour: number): RackLike => ({
  answerId,
  userId,
  name,
  photo: name === null ? null : `${userId}/face.jpg`,
  likedAt: at(hour),
});

// Newest first, as loadRack gives them: three on Sam's answer (one from
// someone you can't see, who still counts), two on yours, none on Alex's.
const LIKES: RackLike[] = [
  like(YOURS.id, "user-sam", "Sam", 9),
  like(SAM.id, "user-riley", "Riley", 8),
  like(SAM.id, "user-ghost", null, 7),
  like(YOURS.id, "user-ghost", null, 6),
  like(SAM.id, "user-casey", "Casey", 5),
];

// The stories, opened at one person's answer.
function storyAt(person: string, { likes = LIKES, now = WEDNESDAY_NOON } = {}) {
  const mix: LoadedMix = { status: "ready", prompt: PROMPT, answer: answerRow(), now };
  const rack: LoadedRack = { status: "ready", answers: [YOURS, SAM, ALEX], comments: [], likes, you: YOU, now };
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

// An element by its data-part: its tag name, opening tag, and everything up
// to its matching closing tag.
function part(markup: string, name: string): { tag: string; open: string; whole: string; start: number; end: number } | null {
  const start = markup.search(new RegExp(`<([a-z0-9]+)(?=[^>]*data-part="${name}")[^>]*>`));
  if (start < 0) return null;
  const tag = markup.slice(start).match(/^<([a-z0-9]+)/)?.[1] ?? "";
  const open = markup.slice(start, markup.indexOf(">", start) + 1);
  let depth = 0;
  const pattern = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
  pattern.lastIndex = start;
  for (let match = pattern.exec(markup); match; match = pattern.exec(markup)) {
    depth += match[1] ? -1 : 1;
    if (depth === 0) {
      const end = match.index + match[0].length;
      return { tag, open, whole: markup.slice(start, end), start, end };
    }
  }
  return null;
}

const attr = (open: string | undefined, name: string) => open?.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const hasAttr = (open: string | undefined, name: string) => new RegExp(`\\s${name}(=|\\s|>|/)`).test(open ?? "");
// Whether a button can't be pressed: disabled, or marked aria-disabled.
const cantPress = (open: string | undefined) => hasAttr(open, "disabled") || attr(open, "aria-disabled") === "true";

describe("the heart in a story", () => {
  it("is a button with data-part=\"like\", inside the story", () => {
    const markup = storyAt("user-sam");
    const heart = part(markup, "like");
    expect(heart, "the heart").not.toBeNull();
    expect(heart?.tag).toBe("button");
    const player = part(markup, "player");
    expect(heart?.start ?? -1).toBeGreaterThan(player?.start ?? Infinity);
    expect(heart?.end ?? Infinity).toBeLessThanOrEqual(player?.end ?? -1);
  });

  it("sits on its own row between the cover and the song title, never over the cover", () => {
    const markup = storyAt("user-sam");
    const stage = part(markup, "stage");
    const heart = part(markup, "like");
    const song = part(markup, "song");
    expect(stage && heart && song, "the cover, the heart and the song").toBeTruthy();
    expect(heart?.start ?? -1).toBeGreaterThanOrEqual(stage?.end ?? Infinity);
    expect(heart?.end ?? Infinity).toBeLessThanOrEqual(song?.start ?? -1);
    expect(stage?.whole).not.toContain('data-part="like"');
    expect(song?.whole).not.toContain('data-part="like"');
  });

  it("is labelled \"Like Sam’s answer\" on Sam's answer", () => {
    const heart = part(storyAt("user-sam"), "like");
    expect(attr(heart?.open, "aria-label")).toBe("Like Sam’s answer");
  });

  it("isn't pressed when you haven't liked the answer, and can be tapped", () => {
    const heart = part(storyAt("user-sam"), "like");
    expect(attr(heart?.open, "aria-pressed")).toBe("false");
    expect(cantPress(heart?.open)).toBe(false);
  });

  it("is pressed when you've liked the answer", () => {
    const heart = part(storyAt("user-sam", { likes: [like(SAM.id, testUser.id, "Test Person", 10), ...LIKES] }), "like");
    expect(attr(heart?.open, "aria-pressed")).toBe("true");
  });

  it("can still be tapped on a closed prompt's answers", () => {
    const heart = part(storyAt("user-sam", { now: SATURDAY_MORNING }), "like");
    expect(heart?.tag).toBe("button");
    expect(attr(heart?.open, "aria-pressed")).toBe("false");
    expect(cantPress(heart?.open)).toBe(false);
  });

  it("shows on your own answer, but can't be tapped to like it", () => {
    const heart = part(storyAt(testUser.id), "like");
    expect(heart, "the heart on your answer").not.toBeNull();
    expect(heart?.tag).toBe("button");
    expect(cantPress(heart?.open)).toBe(true);
  });
});

describe("the like count beside the heart", () => {
  it("is a button with data-part=\"like-count\" saying how many likes you can see", () => {
    const markup = storyAt("user-sam");
    const count = part(markup, "like-count");
    expect(count, "the count").not.toBeNull();
    expect(count?.tag).toBe("button");
    expect(words(count?.whole ?? "")).toBe("3");
  });

  it("counts a like from someone you can no longer see", () => {
    const count = part(storyAt(testUser.id), "like-count");
    expect(words(count?.whole ?? "")).toBe("2");
  });

  it("counts only the likes on the answer showing", () => {
    const only = [like(ALEX.id, "user-riley", "Riley", 3)];
    expect(words(part(storyAt("user-alex", { likes: only }), "like-count")?.whole ?? "")).toBe("1");
    expect(part(storyAt("user-sam", { likes: only }), "like-count")).toBeNull();
  });

  it("sits beside the heart, after the cover and before the song title", () => {
    const markup = storyAt("user-sam");
    const stage = part(markup, "stage");
    const heart = part(markup, "like");
    const count = part(markup, "like-count");
    const song = part(markup, "song");
    expect(count, "the count").not.toBeNull();
    expect(count?.start ?? -1).toBeGreaterThanOrEqual(heart?.end ?? Infinity);
    expect(count?.start ?? -1).toBeGreaterThanOrEqual(stage?.end ?? Infinity);
    expect(count?.end ?? Infinity).toBeLessThanOrEqual(song?.start ?? -1);
  });

  it("isn't shown with no likes: only the heart, and no \"0\"", () => {
    const markup = storyAt("user-alex");
    expect(part(markup, "like")).not.toBeNull();
    expect(part(markup, "like-count")).toBeNull();
    const heart = part(markup, "like");
    const song = part(markup, "song");
    const between = markup.slice(heart?.start ?? 0, song?.start ?? 0);
    expect(words(between)).not.toMatch(/\b0\b/);
  });

  it("shows on your own answer too", () => {
    const count = part(storyAt(testUser.id), "like-count");
    expect(count?.tag).toBe("button");
    expect(words(count?.whole ?? "")).toBe("2");
  });

  // (The gap to the heart, about 6px, is measured by hand in a browser.)
  it("keeps a tap area of at least 44 by 44px, and so does the heart", () => {
    const markup = storyAt("user-sam");
    const classes = (name: string) => (attr(part(markup, name)?.open, "class") ?? "").split(/\s+/);
    expect(classes("like-count")).toEqual(expect.arrayContaining(["min-h-11", "min-w-11"]));
    expect(classes("like")).toContain("size-11");
  });

  it("shows a count above 99 in full", () => {
    const many = Array.from({ length: 120 }, (_, n) => like(SAM.id, `user-${n}`, `Person ${n}`, 200 - n));
    expect(words(part(storyAt("user-sam", { likes: many }), "like-count")?.whole ?? "")).toBe("120");
  });
});
