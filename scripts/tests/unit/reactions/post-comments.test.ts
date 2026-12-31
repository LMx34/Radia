// Commenting on a post on screen: a new comment shows at once and comes back
// to the box if it can't be saved, deleting asks first and undoes itself if
// it fails, and names link to profiles. Taps are followed with
// ../posts/hooks-kit.ts (see ./screen.ts). Threads and reply mode are in
// ../posts/replies-view.test.ts.
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { postComment as post, removeComment } from "@/features/posts/actions";
import { settle, type Found } from "../posts/hooks-kit";
import { ALEX, DANCE, GHOST, NOW, PICK, postComment, SAM, WAVE, YOU } from "./people";
import { feedPost, freshScreen, postPage, RECENT, waiting, type Screen } from "./screen";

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
const posted = vi.mocked(post);
const removed = vi.mocked(removeComment);

const OFFLINE = "We couldn’t post your comment. Please check your connection and try again.";
const COULDNT_DELETE = "We couldn’t delete that comment. Please try again.";

const SAMS = postComment("c-sam", SAM, "Such a good song", 120);
const YOURS = postComment("c-you", YOU, "Never heard this before", 90);
const ALEXS_REPLY = postComment("r-alex", ALEX, "Agreed, on repeat", 60, { parentId: "c-sam" });
const GHOSTS = postComment("c-ghost", GHOST, "Words from the past", 30);
const ALL = [SAMS, YOURS, ALEXS_REPLY, GHOSTS];

const isSheet = (found: Found) => found.props["data-sheet"] === "Comments";
const isDelete = (found: Found) => found.type === "button" && found.props["aria-label"] === "Delete comment";
const asking = (view: Screen) => view.all((found) => found.props["data-confirm-sheet"] === "Delete this comment?").length === 1;
const openSheet = (view: Screen) => view.tap((found) => found.type === "button" && found.props["data-action"] === "comments");
const closeSheet = (view: Screen) => view.tapIn(isSheet, (found) => "data-sheet-close" in found.props);
const sheetOf = (list = ALL, changes: Parameters<typeof feedPost>[0] = {}) => {
  const view = feedPost({ comments: { list, now: NOW }, ...changes });
  openSheet(view);
  return view;
};
const recent = () => (JSON.parse(localStorage.getItem(RECENT) ?? "[]") as { id: string }[]).map((gif) => gif.id);
const EMPTY_BOX = { words: "", gif: null, replying: null, note: null };

beforeEach(() => {
  freshScreen();
  localStorage.setItem(RECENT, JSON.stringify([DANCE, WAVE]));
  posted.mockReset();
  posted.mockResolvedValue({});
  removed.mockReset();
  removed.mockResolvedValue({ ok: true });
});

describe("posting a comment on a post", () => {
  it("shows it at once, still posting and with nothing to tap, and clears the box", async () => {
    const save = waiting<{ error?: string }>();
    posted.mockReturnValue(save.promise);
    const view = sheetOf();
    view.type("  What a tune  ");
    view.submit();
    expect(posted).toHaveBeenCalledTimes(1);
    expect(posted.mock.calls[0]!.slice(0, 2)).toEqual([PICK, "  What a tune  "]);
    expect(posted.mock.calls[0]!.slice(2).filter(Boolean)).toEqual([]);
    expect(view.box()).toEqual(EMPTY_BOX);
    expect(view.comments().at(-1)).toBe("Test Person · posting… What a tune");
    expect(view.inside(view.row("What a tune"), (found) => found.type === "button")).toEqual([]);
    save.finish({});
    await settle();
    expect(view.box()).toEqual(EMPTY_BOX);
  });

  it("does nothing with an empty box", () => {
    const view = sheetOf();
    view.type("  \n ");
    view.submit();
    expect(posted).not.toHaveBeenCalled();
    expect(view.comments()).toHaveLength(3);
  });

  for (const [how, fail, note] of [
    ["isn't saved", () => posted.mockResolvedValue({ error: "Comments open once this pick is revealed." }), "Comments open once this pick is revealed."],
    ["throws", () => posted.mockRejectedValue(new Error("offline")), OFFLINE],
  ] as const) {
    it(`takes it away, and puts the words, GIF and reply mode back with the message, when saving ${how}`, async () => {
      fail();
      const view = sheetOf();
      view.replyTo(SAMS.body);
      view.type("This bit");
      view.chooseGif(WAVE.id);
      view.submit();
      expect(posted.mock.calls).toEqual([[PICK, "This bit", SAMS.id, WAVE]]);
      expect(view.box()).toEqual(EMPTY_BOX);
      expect(view.comments().some((one) => one.includes("This bit"))).toBe(true);
      await settle();
      expect(view.comments().some((one) => one.includes("This bit"))).toBe(false);
      expect(view.box()).toEqual({ words: "This bit", gif: WAVE.id, replying: "Replying to Sam", note });
    });
  }

  it("clears the message when you post again", async () => {
    posted.mockResolvedValueOnce({ error: "We couldn’t post your comment. Please try again." });
    const view = sheetOf();
    view.type("Second time lucky");
    view.submit();
    await settle();
    expect(view.box().note).toBe("We couldn’t post your comment. Please try again.");
    view.submit();
    await settle();
    expect(posted).toHaveBeenCalledTimes(2);
    expect(view.box()).toEqual(EMPTY_BOX);
  });

  it("puts a GIF in Recent only once its comment has saved", async () => {
    const save = waiting<{ error?: string }>();
    posted.mockReturnValue(save.promise);
    const view = sheetOf();
    view.chooseGif(WAVE.id);
    expect(view.box().gif).toBe(WAVE.id);
    view.submit();
    expect(recent()).toEqual([DANCE.id, WAVE.id]);
    save.finish({});
    await settle();
    expect(recent()).toEqual([WAVE.id, DANCE.id]);
  });

  it("leaves Recent alone when a GIF comment isn't saved, or saving it throws", async () => {
    for (const fail of [() => posted.mockResolvedValue({ error: "No" }), () => posted.mockRejectedValue(new Error("offline"))]) {
      fail();
      freshScreen();
      localStorage.setItem(RECENT, JSON.stringify([DANCE, WAVE]));
      const view = sheetOf();
      view.chooseGif(WAVE.id);
      view.submit();
      await settle();
      expect(view.box().gif).toBe(WAVE.id);
      expect(recent()).toEqual([DANCE.id, WAVE.id]);
    }
  });
});

describe("a post's comment box", () => {
  it("is one box for the whole post, keeping its words whoever you reply to", () => {
    const view = sheetOf();
    view.type("Half a thought");
    view.replyTo(SAMS.body);
    expect(view.box()).toEqual({ ...EMPTY_BOX, words: "Half a thought", replying: "Replying to Sam" });
    view.replyTo(GHOSTS.body);
    expect(view.box()).toEqual({ ...EMPTY_BOX, words: "Half a thought", replying: "Replying to Someone" });
    expect(view.all((found) => found.type === "textarea")).toHaveLength(1);
  });

  it("leaves reply mode when the sheet closes", () => {
    const view = sheetOf();
    view.replyTo(SAMS.body);
    expect(view.box().replying).toBe("Replying to Sam");
    closeSheet(view);
    expect(view.has(isSheet)).toBe(false);
    openSheet(view);
    expect(view.box().replying).toBeNull();
  });
});

describe("a comment on a post", () => {
  it("has its time beside the name, before the words", () => {
    expect(sheetOf([SAMS]).comments()).toEqual(["Sam · 2h Such a good song Reply"]);
  });

  it("links the name to their profile, but not for someone whose name you can't see", () => {
    const view = sheetOf();
    const links = (body: string) => new Set(view.inside(view.row(body), (found) => found.type === "a").map((found) => found.props.href));
    expect([...links(SAMS.body)]).toEqual([`/people/${SAM.id}`]);
    expect([...links(GHOSTS.body)]).toEqual([]);
    expect(view.comments().at(-1)).toContain("Someone");
  });

  it("closes the sheet when you tap the name", () => {
    const view = sheetOf();
    view.tapIn(view.row(SAMS.body), (found) => found.type === "a" && view.text(found) === "Sam");
    expect(view.has(isSheet)).toBe(false);
  });
});

describe("deleting a comment on a post", () => {
  it("can be done to your own comments, and to any on your own post", () => {
    const theirs = sheetOf();
    expect(theirs.inside(theirs.row(YOURS.body), isDelete)).toHaveLength(1);
    expect(theirs.inside(theirs.row(SAMS.body), isDelete)).toEqual([]);
    expect(theirs.inside(theirs.row(GHOSTS.body), isDelete)).toEqual([]);
    freshScreen();
    const yours = sheetOf(ALL, { isYou: true, authorId: YOU.id, authorName: YOU.name });
    for (const { body } of [SAMS, YOURS, GHOSTS]) expect(yours.inside(yours.row(body), isDelete), body).toHaveLength(1);
  });

  it("asks first, and deletes nothing if you back out", () => {
    const view = sheetOf();
    view.tapIn(view.row(YOURS.body), isDelete);
    expect(asking(view)).toBe(true);
    expect(removed).not.toHaveBeenCalled();
    expect(view.comments().join()).toContain(YOURS.body);
    view.tap((found) => "data-dismiss" in found.props);
    expect(asking(view)).toBe(false);
    expect(removed).not.toHaveBeenCalled();
    expect(view.comments().join()).toContain(YOURS.body);
  });

  it("takes only that comment away at once, while it deletes", async () => {
    const save = waiting<{ ok: boolean }>();
    removed.mockReturnValue(save.promise);
    const view = sheetOf();
    view.tapIn(view.row(YOURS.body), isDelete);
    view.tap((found) => "data-confirm" in found.props);
    expect(removed.mock.calls).toEqual([[YOURS.id]]);
    expect(view.comments()).toEqual([expect.stringContaining(SAMS.body), expect.stringContaining(GHOSTS.body)]);
    save.finish({ ok: true });
    await settle();
    expect(view.words()).not.toContain(COULDNT_DELETE);
  });

  for (const [how, fail] of [
    ["fails", () => removed.mockResolvedValue({ ok: false })],
    ["throws", () => removed.mockRejectedValue(new Error("offline"))],
  ] as const) {
    it(`brings it back with a message when deleting ${how}`, async () => {
      fail();
      const view = postPage({ comments: ALL });
      view.tapIn(view.row(YOURS.body), isDelete);
      view.tap((found) => "data-confirm" in found.props);
      expect(view.comments().join()).not.toContain(YOURS.body);
      expect(view.words()).not.toContain(COULDNT_DELETE);
      await settle();
      expect(view.comments().join()).toContain(YOURS.body);
      expect(view.words()).toContain(COULDNT_DELETE);
    });
  }
});
