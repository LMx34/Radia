// Liking comments and replies on screen, on a post and in the Midweek Mix: the
// heart and number change at once and go back if saving fails, "by author",
// and the order comments are listed in. Taps are followed with
// ../posts/hooks-kit.ts (see ./screen.ts). Saving is in ./saving.test.ts.
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setMixCommentLike } from "@/features/mix/view-actions";
import { postComment as post, setCommentLike } from "@/features/posts/actions";
import type { Comment, CommentLikes } from "@/features/reactions/types";
import { settle, type Found } from "../posts/hooks-kit";
import { ALEX, answer, mixComment, NOW, postComment, RILEY, SAM, SAMS, YOU } from "./people";
import { feedPost, freshScreen, postPage, stories, waiting, type Screen } from "./screen";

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
vi.mock("@/features/posts/actions", () => ({ postComment: vi.fn(), removeComment: vi.fn(), setLike: vi.fn(), setCommentLike: vi.fn() }));
vi.mock("@/features/mix/actions", () => ({ setMixLike: vi.fn(), submitMixAnswer: vi.fn(), saveMixCaption: vi.fn() }));
vi.mock("@/features/mix/view-actions", () => ({ postMixComment: vi.fn(), markMixViewed: vi.fn(), setMixCommentLike: vi.fn() }));

const COULDNT_SAVE = "Couldn’t save that. Please try again.";
const likes = (count: number, changes: Partial<CommentLikes> = {}): CommentLikes => ({ count, you: false, byAuthor: false, ...changes });
const isHeart = (found: Found) => found.props["data-part"] === "comment-like";
const heart = (view: Screen, body: string) => {
  const [found] = view.inside(view.row(body), isHeart);
  return found && { on: found.props["aria-pressed"], label: found.props["aria-label"], number: view.text(found) };
};
const tapHeart = (view: Screen, body: string) => view.tapIn(view.row(body), isHeart);
const byAuthor = (view: Screen, body: string) => view.inside(view.row(body), (found) => found.props["data-part"] === "by-author").map(view.text);

type Said = [id: string, by: typeof SAM | typeof YOU | typeof ALEX, body: string, ago: number, more?: Partial<Comment>];
const PLACES = [
  {
    place: "a post",
    save: vi.mocked(setCommentLike),
    open: (said: Said[], yours = false) =>
      postPage({
        comments: said.map(([id, by, body, ago, more]) => ({ ...postComment(id, by, body, ago), ...more })),
        ...(yours ? { isYou: true, authorId: YOU.id, authorName: YOU.name } : {}),
      }),
  },
  {
    place: "a Midweek Mix answer",
    save: vi.mocked(setMixCommentLike),
    open: (said: Said[], yours = false) => {
      const on = yours ? answer("a0000009-0000-4000-8000-000000000009", YOU, "Mr. Brightside") : SAMS;
      return stories({ queue: [on], comments: said.map(([id, by, body, ago, more]) => ({ ...mixComment(id, on, by, body, ago), ...more })) });
    },
  },
];

beforeEach(() => {
  freshScreen();
  for (const { save } of PLACES) save.mockReset().mockResolvedValue({ ok: true });
  vi.mocked(post).mockReset().mockResolvedValue({});
});

describe.each(PLACES)("liking a comment on $place", ({ save, open }) => {
  it("shows a heart on every comment, your own included, with a number only when it's liked", () => {
    const view = open([
      ["c-alex", ALEX, "No shot", 50],
      ["c-you", YOU, "My own words", 40, { likes: likes(3, { you: true }) }],
    ]);
    expect(heart(view, "No shot")).toEqual({ on: false, label: "Like Alex’s comment", number: "" });
    expect(heart(view, "My own words")).toEqual({ on: true, label: "Like Test Person’s comment (3 likes)", number: "3" });
  });

  it("likes at once, then unlikes", async () => {
    const saving = waiting<{ ok: boolean }>();
    save.mockReturnValueOnce(saving.promise);
    const view = open([["c-alex", ALEX, "No shot", 50]]);
    tapHeart(view, "No shot");
    expect(save.mock.calls).toEqual([["c-alex", true]]);
    expect(heart(view, "No shot")).toEqual({ on: true, label: "Like Alex’s comment (1 like)", number: "1" });
    saving.finish({ ok: true });
    await settle();
    const liked = open([["c-alex", ALEX, "No shot", 50, { likes: likes(2, { you: true }) }]]);
    save.mockReturnValueOnce(new Promise(() => {}));
    tapHeart(liked, "No shot");
    expect(save.mock.calls.at(-1)).toEqual(["c-alex", false]);
    expect(heart(liked, "No shot")).toMatchObject({ on: false, number: "1" });
  });

  it.each([
    ["isn't saved", () => save.mockResolvedValue({ ok: false })],
    ["throws", () => save.mockRejectedValue(new Error("offline"))],
  ])("goes back, with a note beside that comment only, when it %s", async (_how, fail) => {
    fail();
    const view = open([
      ["c-alex", ALEX, "No shot", 50, { likes: likes(4) }],
      ["c-riley", RILEY, "Classic", 40],
    ]);
    tapHeart(view, "No shot");
    await settle();
    expect(heart(view, "No shot")).toMatchObject({ on: false, number: "4" });
    expect(view.comments().map((one) => one.includes(COULDNT_SAVE))).toEqual([true, false]);
  });

  it("likes a reply the same way", () => {
    const view = open([
      ["c-alex", ALEX, "No shot", 50],
      ["r-riley", RILEY, "Every shot", 40, { parentId: "c-alex", likes: likes(1) }],
    ]);
    view.tap((found) => found.props["data-part"] === "view-replies");
    tapHeart(view, "Every shot");
    expect(save.mock.calls).toEqual([["r-riley", true]]);
  });

  it("says “by author” when the owner liked it", () => {
    const view = open([
      ["c-alex", ALEX, "No shot", 50, { likes: likes(1, { byAuthor: true }) }],
      ["c-riley", RILEY, "Classic", 40, { likes: likes(1) }],
    ]);
    expect(byAuthor(view, "No shot")).toEqual(["Liked by author"]);
    expect(byAuthor(view, "Classic")).toEqual([]);
  });

  it("says it as you like one on your own, but not your own comment", () => {
    save.mockReturnValue(new Promise(() => {}));
    const view = open([["c-alex", ALEX, "No shot", 50], ["c-you", YOU, "My own words", 40]], true);
    tapHeart(view, "No shot");
    tapHeart(view, "My own words");
    expect(byAuthor(view, "No shot")).toEqual(["Liked by author"]);
    expect(byAuthor(view, "My own words")).toEqual([]);
    expect(heart(view, "My own words")).toMatchObject({ on: true, number: "1" });
  });

  it("lists the most liked first, then the oldest, and stays still as you like one", () => {
    save.mockReturnValue(new Promise(() => {}));
    const view = open([
      ["c-1", ALEX, "First", 50],
      ["c-2", RILEY, "Second", 40, { likes: likes(1) }],
      ["c-3", SAM, "Third", 30, { likes: likes(2) }],
      ["c-4", ALEX, "Fourth", 20, { likes: likes(1) }],
    ]);
    const order = () => view.comments().map((one) => ["First", "Second", "Third", "Fourth"].find((word) => one.includes(word)));
    expect(order()).toEqual(["Third", "Second", "Fourth", "First"]);
    tapHeart(view, "Fourth");
    expect(order()).toEqual(["Third", "Second", "Fourth", "First"]);
  });
});

describe("on the Feed", () => {
  const openSheet = (view: Screen) => view.tap((found) => found.type === "button" && found.props["data-action"] === "comments");
  const list = [
    postComment("c-1", ALEX, "First", 50),
    postComment("c-2", RILEY, "Second", 40),
    { ...postComment("c-3", SAM, "Third", 30), likes: likes(2) },
    postComment("c-4", ALEX, "Fourth", 20),
  ];

  it("previews the most liked, then the newest, with no heart in the line", () => {
    const view = feedPost({ comments: { list, now: NOW } });
    const preview = view.find((found) => "data-comments-preview" in found.props, "the preview");
    expect(view.text(preview)).toMatch(/Third.*Fourth.*View all 4 comments/);
    expect(view.has(isHeart)).toBe(false);
  });

  // The same list, changed in place, stands in for fresh data: the post stays
  // on screen when the Feed refreshes.
  it("keeps the preview up to date as the Feed refreshes, with the sheet closed", () => {
    const fresh = [postComment("c-1", ALEX, "First", 50)];
    const view = feedPost({ comments: { list: fresh, now: NOW } });
    const preview = () => view.text(view.find((found) => "data-comments-preview" in found.props, "the preview"));
    expect(preview()).toContain("First");
    fresh.push(postComment("c-2", RILEY, "Second", 40), { ...postComment("c-3", SAM, "Third", 30), likes: likes(5) });
    expect(preview()).toMatch(/Third.*Second/);
    fresh.push(postComment("c-4", YOU, "Brand new", 1));
    expect(preview()).toMatch(/Brand new.*Third/);
    openSheet(view);
    view.tap((found) => "data-sheet-close" in found.props);
    expect(preview()).toMatch(/Third.*Brand new/);
  });

  it("puts your new comment on top, in the sheet and the preview", () => {
    vi.mocked(post).mockReturnValue(new Promise(() => {}));
    const view = feedPost({ comments: { list, now: NOW } });
    openSheet(view);
    view.type("Brand new");
    view.submit();
    expect(view.comments()[0]).toContain("Brand new");
    expect(view.text(view.find((found) => "data-comments-preview" in found.props, "the preview"))).toMatch(/Brand new.*Third/);
  });
});
