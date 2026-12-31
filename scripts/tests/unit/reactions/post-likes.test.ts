// Liking a post on screen: the heart and "Liked by …" change at once and go
// back if saving fails, a double tap on the cover likes and never unlikes,
// your own post has no heart, and the "Likes" sheet lists everyone. Taps are
// followed with ../posts/hooks-kit.ts (see ./screen.ts).
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLike } from "@/features/posts/actions";
import type { Liker } from "@/features/posts/likes";
import { settle, type Found } from "../posts/hooks-kit";
import { ALEX, CASEY, GHOST, PICK, RILEY, SAM, YOU } from "./people";
import { feedPost, freshScreen, postPage, waiting, type Screen } from "./screen";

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
vi.mock("@/features/posts/actions", () => ({ postComment: vi.fn(), removeComment: vi.fn(), setLike: vi.fn() }));
const saved = vi.mocked(setLike);

const COULDNT_SAVE = "Couldn’t save that. Please try again.";
const isHeart = (found: Found) => found.type === "button" && found.props["data-action"] === "like";
const isLikedBy = (found: Found) => found.type === "button" && "data-liked-by" in found.props;
const isCover = (found: Found) => "data-cover" in found.props;
const liked = (view: Screen) => view.find(isHeart, "the heart").props["aria-pressed"];
const likedBy = (view: Screen) => view.all(isLikedBy).map(view.text)[0] ?? null;
// "Liked by …" without the letters standing in for missing photos.
const wording = (view: Screen) => likedBy(view)?.replace(/^.*?(?=Liked by)/, "") ?? null;
const doubleTap = (view: Screen, at = 1000) => {
  view.tap(isCover, { timeStamp: at });
  view.tap(isCover, { timeStamp: at + 150 });
};
const withLikes = (...likers: Liker[]) => feedPost({ likes: { likers } });

beforeEach(() => {
  freshScreen();
  saved.mockReset();
  saved.mockResolvedValue({ ok: true });
});

describe("tapping a post's heart", () => {
  it("likes it at once, putting you first in the list, while it saves", async () => {
    const save = waiting<{ ok: boolean }>();
    saved.mockReturnValue(save.promise);
    const view = withLikes(SAM, RILEY);
    view.tap(isLikedBy);
    expect(liked(view)).toBe(false);
    view.tap(isHeart);
    expect(saved.mock.calls).toEqual([[PICK, true]]);
    expect(liked(view)).toBe(true);
    expect(view.likers()).toEqual([expect.stringMatching(/Test Person You$/), "Sam", "Riley"]);
    save.finish({ ok: true });
    await settle();
    expect(view.words()).not.toContain(COULDNT_SAVE);
  });

  it("takes only you out of the list when you'd already liked it", async () => {
    const save = waiting<{ ok: boolean }>();
    saved.mockReturnValue(save.promise);
    const view = withLikes(SAM, YOU, RILEY);
    view.tap(isLikedBy);
    expect(liked(view)).toBe(true);
    view.tap(isHeart);
    expect(saved.mock.calls).toEqual([[PICK, false]]);
    expect(liked(view)).toBe(false);
    expect(view.likers()).toEqual(["Sam", "Riley"]);
    save.finish({ ok: true });
    await settle();
  });

  it("works the same on a post's own page", async () => {
    const save = waiting<{ ok: boolean }>();
    saved.mockReturnValue(save.promise);
    const view = postPage({ likes: { likers: [] } });
    view.tap(isHeart);
    expect(saved.mock.calls).toEqual([[PICK, true]]);
    expect(liked(view)).toBe(true);
    expect(wording(view)).toBe("Liked by you");
    save.finish({ ok: false });
    await settle();
    expect(liked(view)).toBe(false);
    expect(view.words()).toContain(COULDNT_SAVE);
  });

  for (const [how, fail] of [
    ["isn't saved", () => saved.mockResolvedValue({ ok: false })],
    ["throws (you're offline)", () => saved.mockRejectedValue(new Error("offline"))],
  ] as const) {
    it(`puts the heart and the list back, with a note, when liking ${how}`, async () => {
      fail();
      const view = withLikes(SAM);
      view.tap(isHeart);
      expect(wording(view)).toBe("Liked by Sam and 1 other");
      await settle();
      expect(liked(view)).toBe(false);
      expect(wording(view)).toBe("Liked by Sam");
      expect(view.words()).toContain(COULDNT_SAVE);
    });

    it(`puts your like back where it was, with a note, when unliking ${how}`, async () => {
      fail();
      const view = withLikes(SAM, YOU);
      view.tap(isLikedBy);
      view.tap(isHeart);
      expect(view.likers()).toEqual(["Sam"]);
      await settle();
      expect(liked(view)).toBe(true);
      expect(view.likers()).toEqual(["Sam", expect.stringMatching(/Test Person You$/)]);
      expect(view.words()).toContain(COULDNT_SAVE);
    });
  }

  it("clears the note when you try again", async () => {
    saved.mockResolvedValueOnce({ ok: false });
    const view = withLikes(SAM);
    view.tap(isHeart);
    await settle();
    expect(view.words()).toContain(COULDNT_SAVE);
    view.tap(isHeart);
    expect(view.words()).not.toContain(COULDNT_SAVE);
    await settle();
    expect(view.words()).not.toContain(COULDNT_SAVE);
  });
});

describe("double-tapping a post's cover", () => {
  it("likes the post", async () => {
    const save = waiting<{ ok: boolean }>();
    saved.mockReturnValue(save.promise);
    const view = withLikes(SAM);
    doubleTap(view);
    expect(saved.mock.calls).toEqual([[PICK, true]]);
    expect(liked(view)).toBe(true);
    save.finish({ ok: true });
    await settle();
  });

  it("never unlikes a post you've liked", () => {
    const view = withLikes(YOU, SAM);
    doubleTap(view);
    doubleTap(view, 9000);
    expect(saved).not.toHaveBeenCalled();
    expect(liked(view)).toBe(true);
  });

  it("does nothing for one tap, or two taps seconds apart", () => {
    const view = withLikes(SAM);
    view.tap(isCover, { timeStamp: 1000 });
    view.tap(isCover, { timeStamp: 4000 });
    expect(saved).not.toHaveBeenCalled();
    expect(liked(view)).toBe(false);
  });
});

describe("your own post", () => {
  it("has no heart, and double-tapping the cover doesn't like it, but still shows who liked it", () => {
    const view = feedPost({ isYou: true, authorId: YOU.id, authorName: YOU.name, likes: { likers: [SAM, GHOST] } });
    expect(view.has(isHeart)).toBe(false);
    doubleTap(view);
    expect(saved).not.toHaveBeenCalled();
    expect(wording(view)).toBe("Liked by Sam and 1 other");
  });
});

describe("“Liked by …”", () => {
  it("names one person, then “and 1 other” or “and N others”, and nothing with no likes", () => {
    expect(wording(withLikes(SAM))).toBe("Liked by Sam");
    expect(wording(withLikes(SAM, ALEX))).toBe("Liked by Sam and 1 other");
    expect(wording(withLikes(SAM, ALEX, RILEY, CASEY))).toBe("Liked by Sam and 3 others");
    expect(withLikes().has(isLikedBy)).toBe(false);
  });

  it("names someone else before you, and “you” only when it's just you", () => {
    expect(wording(withLikes(YOU, SAM, RILEY))).toBe("Liked by Sam and 2 others");
    expect(wording(withLikes(YOU))).toBe("Liked by you");
  });

  it("says “someone” for a person whose name you can't see", () => {
    expect(wording(withLikes(GHOST))).toBe("Liked by someone");
  });

  it("shows up to three faces, the person named first", () => {
    const faces = (view: Screen) => view.inside(isLikedBy, (found) => found.type === "img").map((found) => String(found.props.src));
    expect(faces(withLikes(YOU, SAM, RILEY, CASEY))).toEqual(["sam/face.jpg", "you/me.jpg", "riley/face.jpg"].map((photo) => `/api/avatars/${photo}`));
    expect(faces(withLikes(SAM))).toEqual(["/api/avatars/sam/face.jpg"]);
  });
});

describe("a post's “Likes” sheet", () => {
  it("lists everyone who liked it, newest first, with “You” beside you and “Someone” for a name you can't see", () => {
    const view = withLikes(SAM, YOU, GHOST, RILEY);
    expect(view.has((found) => found.props["data-sheet"] === "Likes")).toBe(false);
    view.tap(isLikedBy);
    expect(view.likers()).toEqual(["Sam", "Test Person You", expect.stringMatching(/Someone$/), "Riley"]);
  });

  it("links each name to their profile, except someone whose name you can't see", () => {
    const view = withLikes(SAM, YOU, GHOST);
    view.tap(isLikedBy);
    const sheet = (found: Found) => found.props["data-sheet"] === "Likes";
    expect(view.inside(sheet, (found) => found.type === "a").map((link) => [view.text(link), link.props.href])).toEqual([
      ["Sam", `/people/${SAM.id}`],
      ["Test Person You", `/people/${YOU.id}`],
    ]);
  });
});

describe("the festive hearts", () => {
  it("are on a post you've liked: a Santa at Christmas, and champagne with a sparkle at New Year", () => {
    const classes = (view: Screen) =>
      view.inside(isHeart, () => true).flatMap((found) => String(found.props.className ?? "").split(/\s+/));
    const festive = classes(withLikes(YOU));
    expect(festive).toEqual(expect.arrayContaining(["christmas:hidden", "christmas:inline", "new-year:text-champagne", "new-year:inline"]));
    expect(classes(withLikes(SAM)).filter((name) => /^(christmas|new-year):/.test(name))).toEqual([]);
  });
});
