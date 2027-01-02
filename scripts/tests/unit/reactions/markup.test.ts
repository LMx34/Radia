// What likes and comments draw, for set posts and answers, compared with the
// outlines in ./expected (see ./markup.ts): a post card on the Feed, its
// comments and "Likes" sheets, and a Midweek Mix story with its likes and
// comments (who's in a story's comments and "Likes" sheet is left out here:
// see ./mix-comments.test.ts, ./mix-likes.test.ts and ./everyone.test.ts).
// The pages themselves are in ./pages.test.ts.
import type { ReactNode } from "react";
import { beforeEach, describe, it, vi } from "vitest";
import { setMixLike } from "@/features/mix/actions";
import { postMixComment } from "@/features/mix/view-actions";
import type { Post } from "@/features/posts/card";
import { postComment as post } from "@/features/posts/actions";
import type { Found } from "../posts/hooks-kit";
import { expectMarkup, withoutPeople } from "./markup";
import { ALEX, CASEY, DANCE, GHOST, mixComment, mixLike, NOW, postComment, RILEY, RILEYS, SAM, SAMS, WAVE, YOU, YOURS } from "./people";
import { feedPost, freshScreen, postPage, RECENT, stories, type Screen } from "./screen";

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
vi.mock("@/features/mix/actions", () => ({ setMixLike: vi.fn(), submitMixAnswer: vi.fn(), saveMixCaption: vi.fn() }));
vi.mock("@/features/mix/view-actions", () => ({ postMixComment: vi.fn(), markMixViewed: vi.fn() }));

// A comment with two replies (one a GIF), yours with only a GIF, and one from
// someone whose name you can't see.
const COMMENTS = [
  postComment("c-sam", SAM, "Such a good song\nand album", 150, { gif: DANCE }),
  postComment("c-you", YOU, "", 100, { gif: WAVE }),
  postComment("r-alex", ALEX, "Agreed, on repeat", 90, { parentId: "c-sam" }),
  postComment("r-you", YOU, "Same", 80, { parentId: "c-sam", gif: WAVE }),
  postComment("c-ghost", GHOST, "Words from the past", 3 * 24 * 60),
];
const LIKERS = [RILEY, YOU, GHOST, SAM, CASEY];
const mixComments = COMMENTS.map((one) => ({ ...one, answerId: SAMS.id }));
const mixLikes = LIKERS.map((person, index) => mixLike(SAMS, person, index + 1));

const FULL: Partial<Post> = {
  streak: 4,
  explicit: true,
  albumColour: "#3a86ff",
  previewSources: ["https://audio.example/preview.m4a"],
  songCounts: { thisWeek: 3, before: 5, latestWeek: true },
  listeners: 4,
  likes: { likers: LIKERS },
  comments: { list: COMMENTS, now: NOW },
};
const YOUR_POST: Partial<Post> = { ...FULL, isYou: true, authorId: YOU.id, authorName: YOU.name, authorPhoto: YOU.photo };

const part = (name: string) => (found: Found) => found.props["data-part"] === name;
const openComments = (view: Screen) => view.tap((found) => found.props["data-action"] === "comments");
const openLikes = (view: Screen) => view.tap((found) => "data-liked-by" in found.props);

beforeEach(() => {
  freshScreen();
  localStorage.setItem(RECENT, JSON.stringify([DANCE, WAVE]));
  // Saves stay on their way.
  for (const action of [post, postMixComment, setMixLike]) vi.mocked(action as () => Promise<never>).mockReturnValue(new Promise(() => {}));
});

describe("a post on the Feed", () => {
  it("is unchanged with likes, comments and GIFs", () => {
    expectMarkup("post-full", feedPost(FULL).markup());
  });

  it("is unchanged with no likes or comments", () => {
    expectMarkup("post-empty", feedPost({ caption: null }).markup());
  });

  it("is unchanged when it's yours", () => {
    expectMarkup("post-yours", feedPost(YOUR_POST).markup());
  });
});

describe("a post's comments sheet", () => {
  it("is unchanged with a thread open, a GIF chosen and a reply being written", () => {
    const view = feedPost(FULL);
    openComments(view);
    view.tap(part("view-replies"));
    view.replyTo("Such a good song");
    view.type("Me too");
    view.chooseGif(DANCE.id);
    expectMarkup("comments-sheet", view.markup());
  });

  it("is unchanged while a reply is being posted", () => {
    const view = feedPost(FULL);
    openComments(view);
    view.replyTo("Words from the past");
    view.type("Who said that?");
    view.submit();
    expectMarkup("comments-sheet-posting", view.markup());
  });

  it("is unchanged on your own post, where every comment can be deleted", () => {
    const view = feedPost(YOUR_POST);
    openComments(view);
    view.tap((found) => found.type === "button" && found.props["aria-label"] === "Delete comment");
    expectMarkup("comments-sheet-yours", view.markup());
  });

  it("is unchanged with no comments", () => {
    const view = feedPost();
    openComments(view);
    expectMarkup("comments-sheet-empty", view.markup());
  });
});

describe("a post's “Likes” sheet", () => {
  it("is unchanged", () => {
    const view = feedPost(FULL);
    openLikes(view);
    expectMarkup("likes-sheet", view.markup());
  });
});

describe("a post with its comments listed under it", () => {
  it("is unchanged with a thread open", () => {
    const view = postPage({ ...FULL, comments: COMMENTS });
    view.tap(part("view-replies"));
    expectMarkup("post-with-comments", view.markup());
  });
});

describe("a story", () => {
  const story = () => stories({ queue: [SAMS, RILEYS], comments: mixComments, likes: mixLikes });

  it("is unchanged with likes, a thread open, a GIF chosen and a reply being written", () => {
    const view = story();
    view.tap(part("view-replies"));
    view.replyTo("Such a good song");
    view.type("Me too");
    view.chooseGif(DANCE.id);
    expectMarkup("story-full", withoutPeople(view.markup()));
  });

  it("is unchanged while a comment and a like are being saved", () => {
    const view = stories({ queue: [SAMS], comments: mixComments.slice(0, 1), likes: [mixLike(SAMS, RILEY, 1)] });
    view.tap(part("like"));
    view.type("What a tune");
    view.submit();
    expectMarkup("story-posting", withoutPeople(view.markup()));
  });

  it("is unchanged with no likes or comments", () => {
    expectMarkup("story-empty", stories({ queue: [SAMS, RILEYS], at: 1 }).markup());
  });

  it("is unchanged on your own answer", () => {
    const comments = [mixComment("c-1", YOURS, SAM, "Love it", 5)];
    expectMarkup("story-yours", withoutPeople(stories({ queue: [YOURS], comments, likes: [mixLike(YOURS, SAM, 3)] }).markup()));
  });

  it("is unchanged with its “Likes” sheet open", () => {
    const view = story();
    view.tap(part("like-count"));
    expectMarkup("story-likes-sheet", withoutPeople(view.markup()));
  });
});
