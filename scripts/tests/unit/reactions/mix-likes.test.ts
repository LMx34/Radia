// Liking a Midweek Mix answer on screen: the heart and the number change at
// once and go back if saving fails, your own answer's heart is disabled, and
// the "Likes" sheet lists everyone, with links to their profiles, and keeps its
// other taps from the story. Taps are followed with ../posts/hooks-kit.ts (see ./screen.ts).
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setMixLike } from "@/features/mix/actions";
import type { RackLike } from "@/features/mix/load-rack";
import { settle, type Found } from "../posts/hooks-kit";
import { GHOST, mixLike, RILEY, SAM, SAMS, SAMS_ANSWER, RILEYS, YOU, YOURS } from "./people";
import { freshScreen, stories, waiting, type Screen } from "./screen";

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
const saved = vi.mocked(setMixLike);

const COULDNT_SAVE = "Couldn’t save that. Please try again.";
const part = (name: string) => (found: Found) => found.props["data-part"] === name;
const isHeart = (found: Found) => found.type === "button" && part("like")(found);
const isCount = (found: Found) => found.type === "button" && part("like-count")(found);
const liked = (view: Screen) => view.find(isHeart, "the heart").props["aria-pressed"];
const count = (view: Screen) => view.all(isCount).map(view.text)[0] ?? null;
const samsStory = (...likes: RackLike[]) => stories({ queue: [SAMS, RILEYS], likes });

beforeEach(() => {
  freshScreen();
  saved.mockReset();
  saved.mockResolvedValue({ ok: true });
});

describe("tapping an answer's heart", () => {
  it("likes it at once, putting you first in the list, while it saves", async () => {
    const save = waiting<{ ok: boolean }>();
    saved.mockReturnValue(save.promise);
    const view = samsStory(mixLike(SAMS, RILEY, 10), mixLike(SAMS, GHOST, 20));
    view.tap(isCount);
    expect([liked(view), count(view)]).toEqual([false, "2"]);
    view.tap(isHeart);
    expect(saved.mock.calls).toEqual([[SAMS_ANSWER, true]]);
    expect([liked(view), count(view)]).toEqual([true, "3"]);
    expect(view.likers()).toEqual(["Test Person You", "Riley", expect.stringMatching(/Someone$/)]);
    save.finish({ ok: true });
    await settle();
    expect(view.words()).not.toContain(COULDNT_SAVE);
  });

  it("takes only you out of the list when you'd already liked it", async () => {
    const save = waiting<{ ok: boolean }>();
    saved.mockReturnValue(save.promise);
    const view = samsStory(mixLike(SAMS, RILEY, 10), mixLike(SAMS, YOU, 15), mixLike(SAMS, GHOST, 20));
    view.tap(isCount);
    view.tap(isHeart);
    expect(saved.mock.calls).toEqual([[SAMS_ANSWER, false]]);
    expect([liked(view), count(view)]).toEqual([false, "2"]);
    expect(view.likers()).toEqual(["Riley", expect.stringMatching(/Someone$/)]);
    save.finish({ ok: true });
    await settle();
  });

  it("shows the number for the first like, and nothing once the last is taken away", async () => {
    const save = waiting<{ ok: boolean }>();
    saved.mockReturnValue(save.promise);
    const none = samsStory();
    expect(count(none)).toBeNull();
    none.tap(isHeart);
    expect(count(none)).toBe("1");

    freshScreen();
    const yours = samsStory(mixLike(SAMS, YOU, 5));
    expect(count(yours)).toBe("1");
    yours.tap(isHeart);
    expect(count(yours)).toBeNull();
    save.finish({ ok: true });
    await settle();
  });

  for (const [how, fail] of [
    ["isn't saved", () => saved.mockResolvedValue({ ok: false })],
    ["throws (you're offline)", () => saved.mockRejectedValue(new Error("offline"))],
  ] as const) {
    it(`puts the heart and the number back, with a note, when liking ${how}`, async () => {
      fail();
      const view = samsStory(mixLike(SAMS, RILEY, 10));
      view.tap(isHeart);
      expect([liked(view), count(view)]).toEqual([true, "2"]);
      await settle();
      expect([liked(view), count(view)]).toEqual([false, "1"]);
      expect(view.words()).toContain(COULDNT_SAVE);
    });

    it(`puts your like back where it was, with a note, when unliking ${how}`, async () => {
      fail();
      const view = samsStory(mixLike(SAMS, RILEY, 10), mixLike(SAMS, YOU, 15));
      view.tap(isCount);
      view.tap(isHeart);
      expect(count(view)).toBe("1");
      await settle();
      expect([liked(view), count(view)]).toEqual([true, "2"]);
      expect(view.likers()).toEqual(["Riley", "Test Person You"]);
      expect(view.words()).toContain(COULDNT_SAVE);
    });
  }
});

describe("your own answer", () => {
  it("has a disabled heart that never likes it, with the number of likes beside it", () => {
    const view = stories({ queue: [YOURS], likes: [mixLike(YOURS, SAM, 5), mixLike(YOURS, GHOST, 9)] });
    const heart = view.find(isHeart, "the heart");
    expect(heart.props.disabled).toBe(true);
    (heart.props.onClick as ((event: unknown) => void) | undefined)?.({ stopPropagation() {}, preventDefault() {} });
    expect(saved).not.toHaveBeenCalled();
    expect([liked(view), count(view)]).toEqual([false, "2"]);
  });
});

describe("an answer's “Likes” sheet", () => {
  const sheet = (found: Found) => found.props["data-sheet"] === "Likes";
  const row = (name: string, view: Screen) => (found: Found) => found.type === "li" && view.text(found).includes(name);

  it("lists everyone who liked that answer, newest first, each name and photo leading to their profile", () => {
    const view = samsStory(mixLike(RILEYS, SAM, 1), mixLike(SAMS, RILEY, 10), mixLike(SAMS, YOU, 15), mixLike(SAMS, GHOST, 20));
    expect(view.has(sheet)).toBe(false);
    view.tap(isCount);
    expect(view.likers()).toEqual(["Riley", "Test Person You", expect.stringMatching(/Someone$/)]);
    const links = view.inside(sheet, (found) => found.type === "a");
    expect([...new Set(links.map((link) => link.props.href))]).toEqual([RILEY, YOU].map(({ id }) => `/people/${id}`));
    expect(links.map(view.text).join(" ")).toMatch(/Riley.*Test Person/);
    // Back returns to the Mix, so the profile never takes its place.
    expect(links.filter((link) => link.props.replace)).toEqual([]);
  });

  it("keeps its taps to itself, so the story never moves on", () => {
    const moved = vi.fn();
    const view = stories({ queue: [SAMS, RILEYS], likes: [mixLike(SAMS, RILEY, 10)], onIndex: moved, onRack: moved });
    view.tap(isCount);
    expect(moved).not.toHaveBeenCalled();
    for (const name of ["onPointerDown", "onClick"]) {
      const heard = view.send(name, row("Riley", view));
      expect(heard.filter(part("player")), name).toEqual([]);
    }
    expect(moved).not.toHaveBeenCalled();
    expect(view.has(sheet)).toBe(true);
    // ...while the same tap on the story itself does move on.
    view.tap(part("song"));
    expect(moved).toHaveBeenCalledWith(1);
  });
});

describe("the festive hearts", () => {
  it("are never on the mix, liked or not", () => {
    for (const likes of [[mixLike(SAMS, YOU, 5)], [mixLike(SAMS, RILEY, 5)]]) {
      freshScreen();
      const view = samsStory(...likes);
      const classes = view.inside(part("likes"), () => true).flatMap((found) => String(found.props.className ?? "").split(/\s+/));
      expect(classes).toContain("size-6");
      expect(classes.filter((name) => /christmas|new-year|champagne|santa/.test(name))).toEqual([]);
    }
  });
});
