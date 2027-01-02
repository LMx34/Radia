// Commenting on a Midweek Mix answer on screen: a new comment shows at once
// and comes back to that answer's box if it can't be saved, each answer keeps
// its own draft, and names and photos lead to profiles. Taps are followed with
// ../posts/hooks-kit.ts (see ./screen.ts). Threads and reply mode are in
// ../mix/story-replies-taps.test.ts.
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { postMixComment } from "@/features/mix/view-actions";
import { settle, type Found } from "../posts/hooks-kit";
import { ALEX, DANCE, GHOST, mixComment, RILEYS, SAM, SAMS, SAMS_ANSWER, WAVE, YOU, YOURS } from "./people";
import { freshScreen, RECENT, stories, waiting } from "./screen";

vi.mock("react", async (original) => (await import("../posts/hooks-kit")).withTestHooks(await original()));
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  flushSync: (callback: () => unknown) => callback(),
  createPortal: (children: ReactNode) => children,
}));
vi.mock("next/link", async () => ({ default: (await import("./stand-ins")).Link }));
vi.mock("next/image", async () => ({ default: (await import("./stand-ins")).Picture }));
vi.mock("next/navigation", async () => (await import("./stand-ins")).navigation);
vi.mock("@/components/bottom-sheet", async () => (await import("./stand-ins")).bottomSheet);
vi.mock("@/components/confirm-sheet", async () => (await import("./stand-ins")).confirmSheet);
vi.mock("@/features/mix/actions", () => ({ setMixLike: vi.fn(), submitMixAnswer: vi.fn(), saveMixCaption: vi.fn() }));
vi.mock("@/features/mix/view-actions", () => ({ postMixComment: vi.fn(), markMixViewed: vi.fn() }));
const posted = vi.mocked(postMixComment);

const OFFLINE = "We couldn’t post your comment. Please check your connection and try again.";
const REFUSED = "You can’t comment on this answer.";

const ALEXS = mixComment("c-alex", SAMS, ALEX, "No shot you picked this", 120);
const MINE = mixComment("c-you", SAMS, YOU, "The album art goes hard", 90);
const GHOSTS = mixComment("c-ghost", SAMS, GHOST, "Words from the past", 60);
const ON_RILEYS = mixComment("c-sam", RILEYS, SAM, "A classic", 30);
const ALL = [ALEXS, MINE, GHOSTS, ON_RILEYS];

const EMPTY_BOX = { words: "", gif: null, replying: null, note: null };
const recent = () => (JSON.parse(localStorage.getItem(RECENT) ?? "[]") as { id: string }[]).map((gif) => gif.id);
const open = (at = 0) => {
  const view = stories({ queue: [SAMS, RILEYS], comments: ALL, at });
  return { ...view, next: () => view.tap(view.button("Next answer")), back: () => view.tap(view.button("Previous answer")) };
};

beforeEach(() => {
  freshScreen();
  localStorage.setItem(RECENT, JSON.stringify([DANCE, WAVE]));
  posted.mockReset();
  posted.mockResolvedValue({});
});

describe("posting a comment on an answer", () => {
  it("shows it at once, still posting and with nothing to tap, and clears the box", async () => {
    const save = waiting<{ error?: string }>();
    posted.mockReturnValue(save.promise);
    const view = open();
    view.type("  What a tune  ");
    view.submit();
    expect(posted).toHaveBeenCalledTimes(1);
    expect(posted.mock.calls[0]!.slice(0, 2)).toEqual([SAMS_ANSWER, "  What a tune  "]);
    expect(posted.mock.calls[0]!.slice(2).filter(Boolean)).toEqual([]);
    expect(view.box()).toEqual(EMPTY_BOX);
    expect(view.comments().at(-1)).toBe("Test Person What a tune Posting…");
    expect(view.inside(view.row("What a tune"), (found) => found.type === "button")).toEqual([]);
    save.finish({});
    await settle();
    expect(view.box()).toEqual(EMPTY_BOX);
  });

  for (const [how, fail, note] of [
    ["isn't saved", () => posted.mockResolvedValue({ error: REFUSED }), REFUSED],
    ["throws", () => posted.mockRejectedValue(new Error("offline")), OFFLINE],
  ] as const) {
    it(`takes it away, and puts the words, GIF and reply mode back with the message, when saving ${how}`, async () => {
      fail();
      const view = open();
      view.replyTo(ALEXS.body);
      view.type("This bit");
      view.chooseGif(WAVE.id);
      view.submit();
      expect(posted.mock.calls).toEqual([[SAMS_ANSWER, "This bit", ALEXS.id, WAVE]]);
      expect(view.box()).toEqual(EMPTY_BOX);
      expect(view.comments().some((one) => one.includes("This bit"))).toBe(true);
      await settle();
      expect(view.comments().some((one) => one.includes("This bit"))).toBe(false);
      expect(view.box()).toEqual({ words: "This bit", gif: WAVE.id, replying: "Replying to Alex", note });
    });
  }

  it("puts a GIF in Recent only once its comment has saved", async () => {
    const save = waiting<{ error?: string }>();
    posted.mockReturnValue(save.promise);
    const view = open();
    view.chooseGif(WAVE.id);
    view.submit();
    expect(recent()).toEqual([DANCE.id, WAVE.id]);
    save.finish({});
    await settle();
    expect(recent()).toEqual([WAVE.id, DANCE.id]);
  });

  it("leaves Recent alone when a GIF comment isn't saved, or saving it throws", async () => {
    for (const fail of [() => posted.mockResolvedValue({ error: REFUSED }), () => posted.mockRejectedValue(new Error("offline"))]) {
      fail();
      freshScreen();
      localStorage.setItem(RECENT, JSON.stringify([DANCE, WAVE]));
      const view = open();
      view.chooseGif(WAVE.id);
      view.submit();
      await settle();
      expect(view.box().gif).toBe(WAVE.id);
      expect(recent()).toEqual([DANCE.id, WAVE.id]);
    }
  });
});

describe("each answer's draft", () => {
  it("keeps its own words, GIF and reply mode, and nothing follows you to another answer", () => {
    const view = open();
    view.replyTo(ALEXS.body);
    view.type("For Sam");
    view.chooseGif(DANCE.id);
    view.next();
    expect(view.comments()).toEqual([expect.stringContaining(ON_RILEYS.body)]);
    expect(view.box()).toEqual(EMPTY_BOX);
    view.type("For Riley");
    view.back();
    expect(view.box()).toEqual({ words: "For Sam", gif: DANCE.id, replying: "Replying to Alex", note: null });
    view.next();
    expect(view.box()).toEqual({ ...EMPTY_BOX, words: "For Riley" });
  });

  it("gets back its own failed comment and message, even once you've moved on", async () => {
    const save = waiting<{ error?: string }>();
    posted.mockReturnValue(save.promise);
    const view = open();
    view.replyTo(ALEXS.body);
    view.type("Did this save?");
    view.submit();
    view.next();
    save.fail(new Error("offline"));
    await settle();
    expect(view.box()).toEqual(EMPTY_BOX);
    expect(view.comments()).toEqual([expect.stringContaining(ON_RILEYS.body)]);
    view.back();
    expect(view.box()).toEqual({ words: "Did this save?", gif: null, replying: "Replying to Alex", note: OFFLINE });
  });
});

describe("a comment on an answer", () => {
  it("has its time under the words, and a name and photo that lead to their profile", () => {
    const view = open();
    expect(view.comments()).toEqual([
      "A Alex No shot you picked this 2h Reply",
      "Test Person The album art goes hard 1h Reply",
      "? Someone Words from the past 1h Reply",
    ]);
    for (const comment of [ALEXS, MINE]) {
      const links = view.inside(view.row(comment.body), (found: Found) => found.type === "a");
      expect(links.length, comment.body).toBeGreaterThan(0);
      expect(new Set(links.map((link) => link.props.href))).toEqual(new Set([`/people/${comment.authorId}`]));
      expect(links.map(view.text).join(" ")).toContain(comment.name);
    }
    const yours = view.inside(view.row(MINE.body), (found: Found) => found.type === "a");
    expect(yours.map((link) => renderToStaticMarkup(link.props.children)).join(""), "your photo").toContain("you/me.jpg");
    // Someone whose name can't be looked up has no profile to open.
    expect(view.inside(view.row(GHOSTS.body), (found: Found) => found.type === "a")).toEqual([]);
  });

  it("never has a delete button, on your own comments or your own answer", () => {
    const view = stories({ queue: [YOURS], comments: [mixComment("c-1", YOURS, SAM, "Love it", 5), mixComment("c-2", YOURS, YOU, "Thanks", 4)] });
    expect(view.comments()).toHaveLength(2);
    expect(view.all((found) => /delete/i.test(String(found.props["aria-label"] ?? "")) || /^delete/i.test(view.text(found)))).toEqual([]);
  });
});
