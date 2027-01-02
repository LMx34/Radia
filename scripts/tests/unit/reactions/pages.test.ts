// Loading likes and comments: the Feed, a post's own page and the Midweek
// Mix's rack, each drawn or loaded for real from a pretend database
// (./database.ts) that gives back only what's asked for, in the order asked
// for. They're given the same values for the same rows as before, ask the
// database for no more, and say the same when it fails. The posts and pages
// are compared with the outlines in ./expected, as is the "You" pill on the
// profile and group pages.
//
// PostCard and PostComments are the real ones, watched to see what they're given.
import { createElement, type ComponentProps } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadRackAndDetails } from "@/features/mix/load-rack";
import type { Post } from "@/features/posts/card";
import type { PostComments } from "@/features/posts/comments";
import { all, parse, wordsOf, type Node } from "../admin/outline";
import { fake } from "../support/fake-supabase";
import { database } from "./database";
import { expectMarkup, outlineOf } from "./markup";
import { ALEX, COVER, DANCE, GHOST, JORDAN, minutesAgo, NOW, PICK, PROMPT, REVEALED, RILEY, RILEYS_ANSWER, SAM, SAMS_ANSWER, WAVE, YOU } from "./people";

const given = vi.hoisted(() => ({ posts: [] as unknown[], comments: [] as unknown[] }));
vi.mock("@/features/posts/card", async (original) => {
  const real = await original<typeof import("@/features/posts/card")>();
  const { createElement: draw } = await import("react");
  return {
    ...real,
    PostCard: (props: ComponentProps<typeof real.PostCard>) => {
      given.posts.push(props.post);
      return draw(real.PostCard, props);
    },
  };
});
vi.mock("@/features/posts/comments", async (original) => {
  const real = await original<typeof import("@/features/posts/comments")>();
  const { createElement: draw } = await import("react");
  return {
    ...real,
    PostComments: (props: ComponentProps<typeof real.PostComments>) => {
      given.comments.push(props);
      return draw(real.PostComments, props);
    },
  };
});
vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("next/link", async () => ({ default: (await import("./stand-ins")).Link }));
vi.mock("next/image", async () => ({ default: (await import("./stand-ins")).Picture }));
vi.mock("next/navigation", async () => (await import("./stand-ins")).navigation);
vi.mock("next/font/google", () => ({ Bebas_Neue: () => ({ className: "bebas", style: {} }) }));

const { default: FeedPage } = await import("@/app/(app)/feed/page");
const { default: PostPage } = await import("@/app/(app)/posts/[id]/page");
const { default: ProfilePage } = await import("@/app/(app)/people/[id]/page");
const { default: GroupPage } = await import("@/app/(app)/groups/[id]/page");

const postsGiven = () => given.posts as Post[];
const commentsGiven = () => given.comments as ComponentProps<typeof PostComments>[];

async function draw(Page: unknown, props: Record<string, unknown>): Promise<Node> {
  const stream = await renderToReadableStream(createElement(Page as never, props as never), {
    onError: () => {},
    progressiveChunkSize: Number.MAX_SAFE_INTEGER, // nothing sent separately
  });
  await stream.allReady;
  return parse(await new Response(stream).text());
}
const drawFeed = () => draw(FeedPage, { searchParams: Promise.resolve({}) });
const drawPost = (id = PICK) => draw(PostPage, { params: Promise.resolve({ id }) });

const at = (minutes: number) => new Date(minutesAgo(minutes)).toISOString();
const profile = ({ name, photo }: { name: string | null; photo: string | null }) => (name === null ? null : { display_name: name, avatar_url: photo });
type Person = Parameters<typeof profile>[0] & { id: string };

const NO_GIF = { gif_id: null, gif_title: null, gif_width: null, gif_height: null };
const DANCE_ROW = { gif_id: DANCE.id, gif_title: DANCE.title, gif_width: 480, gif_height: 270 };
const commentRow = (id: string, by: Person, body: string, ago: number, changes: Record<string, unknown> = {}) => ({
  id,
  user_id: by.id,
  parent_id: null,
  body,
  created_at: at(ago),
  ...NO_GIF,
  profiles: profile(by),
  ...changes,
});
const likeRow = (by: Person, ago: number) => ({ user_id: by.id, created_at: at(ago), profiles: profile(by) });

// Out of order, so the order given is the one asked for. One comment's GIF
// has an ID Radia would never show, and another's has no size.
const COMMENT_ROWS = [
  commentRow("c-ghost", GHOST, "Words from the past", 60),
  commentRow("c-sam", SAM, "Such a good song", 150, DANCE_ROW),
  commentRow("c-you", YOU, "", 20, { ...DANCE_ROW, gif_id: WAVE.id, gif_title: null, gif_width: 120, gif_height: 90 }),
  commentRow("r-alex", ALEX, "Agreed", 90, { parent_id: "c-sam" }),
  commentRow("c-riley", RILEY, "Odd GIF", 40, { ...DANCE_ROW, gif_id: "../evil" }),
  commentRow("c-alex", ALEX, "Another odd GIF", 30, { ...DANCE_ROW, gif_width: 0 }),
];
const LIKE_ROWS = [likeRow(SAM, 90), likeRow(YOU, 10), likeRow(GHOST, 50)];

// The same rows, as the components are given them: comments oldest first,
// likes newest first, no name or photo for someone who can't be seen, and no
// GIF that isn't valid.
const loadedComment = (id: string, by: Person, body: string, ago: number, changes: Record<string, unknown> = {}) => ({
  id,
  authorId: by.id,
  name: by.name,
  photo: by.photo,
  body,
  postedAt: minutesAgo(ago),
  parentId: null,
  gif: null,
  ...changes,
});
const COMMENTS_LOADED = [
  loadedComment("c-sam", SAM, "Such a good song", 150, { gif: DANCE }),
  loadedComment("r-alex", ALEX, "Agreed", 90, { parentId: "c-sam" }),
  loadedComment("c-ghost", GHOST, "Words from the past", 60),
  loadedComment("c-riley", RILEY, "Odd GIF", 40),
  loadedComment("c-alex", ALEX, "Another odd GIF", 30),
  loadedComment("c-you", YOU, "", 20, { gif: WAVE }),
];
const LIKES_LOADED = [YOU, GHOST, SAM].map(({ id, name, photo }) => ({ id, name, photo }));
const VIEWER = { id: YOU.id, name: YOU.name, photo: YOU.photo };

const GHOSTS_PICK = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const YOUR_NEXT_PICK = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"; // for next Sunday, still secret
const pickRow = (id: string, by: Person, ago: number, changes: Record<string, unknown> = {}) => ({
  id,
  user_id: by.id,
  created_at: at(ago),
  reveal_at: REVEALED,
  spotify_track_id: "track",
  track_name: "HUMBLE.",
  artist_name: "Kendrick Lamar",
  album_name: "DAMN.",
  album_art_url: COVER,
  album_colour: "#3a86ff",
  spotify_url: "https://open.spotify.com/track/x",
  preview_url: null,
  music: null,
  caption: "On repeat",
  profiles: profile(by),
  comments: [],
  likes: [],
  ...changes,
});
const PICK_ROWS = [
  pickRow(GHOSTS_PICK, GHOST, 1000, { caption: null }),
  pickRow(PICK, JORDAN, 2000, { comments: COMMENT_ROWS, likes: LIKE_ROWS }),
  pickRow("cccccccc-cccc-4ccc-8ccc-cccccccccccc", SAM, 12_000, { reveal_at: "2026-12-13T03:00:00+00:00" }),
  pickRow(YOUR_NEXT_PICK, YOU, 30, { reveal_at: "2026-12-27T03:00:00+00:00", likes: LIKE_ROWS }),
];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubGlobal("fetch", async () => Promise.reject(new Error("No network in unit tests")));
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { signIn } = await import("../support/user");
  signIn({ photo: YOU.photo });
  database.reset();
  database.holds("picks", PICK_ROWS);
  database.holds("comments", COMMENT_ROWS.map((row) => ({ ...row, pick_id: PICK })));
  given.posts.length = 0;
  given.comments.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

// The tables these pages must never read with the server's key.
const privateTables = ["picks", "comments", "likes", "profiles", "mix_answers", "mix_comments", "mix_likes"];
const expectOwnLogin = () => expect(privateTables.filter((table) => fake().wasCalled(`table:${table}`))).toEqual([]);

// Fails for any request beyond how many of each the page makes today.
function expectAtMost(allowed: Record<string, number>) {
  const requests = database.requests();
  const over = Object.entries(requests).filter(([name, times]) => times > (allowed[name] ?? 0));
  expect(Object.fromEntries(over)).toEqual({});
}

describe("the Feed", () => {
  it("gives each post its likes, newest first, and its comments, oldest first", async () => {
    await drawFeed();
    expect(postsGiven().map((post) => post.id)).toEqual([PICK, GHOSTS_PICK]);
    const [post] = postsGiven();
    expect(post).toMatchObject({ authorId: JORDAN.id, authorName: "Jordan", authorPhoto: JORDAN.photo, isYou: false, viewer: VIEWER });
    expect(post!.likes).toEqual({ likers: LIKES_LOADED });
    expect(post!.comments).toEqual({ list: COMMENTS_LOADED, now: NOW });
  });

  it("calls the author “Someone”, with no photo, when their profile can't be seen", async () => {
    await drawFeed();
    expect(postsGiven()[1]).toMatchObject({ authorId: GHOST.id, authorName: "Someone", authorPhoto: null });
  });

  it("draws the same posts as before", async () => {
    const posts = all(await drawFeed(), "article");
    expect(posts).toHaveLength(2);
    expectMarkup("feed-posts", { tag: "", attributes: {}, children: posts });
  });

  it("loads its posts, comments and likes in one request, with your own login", async () => {
    await drawFeed();
    const { picks, comments = 0, likes = 0 } = database.requests();
    expect({ picks, comments, likes }).toEqual({ picks: 1, comments: 0, likes: 0 });
    expectAtMost({
      people_cards: 3, // names of people you aren't connected to
      comment_like_counts: 1,
      picks: 1,
      groups: 1,
      my_group_streaks: 1,
      pick_streaks: 1,
      song_pick_counts: 1,
      post_listen_counts: 1,
      my_preferences: 1,
      mix_prompts: 1,
      friend_suggestions: 1,
      has_sent_feedback: 1, // whether to show "Leave feedback"
    });
    expectOwnLogin();
  });

  it("says so when it can't load", async () => {
    database.fail("picks");
    const page = await drawFeed();
    expect(wordsOf(page)).toContain("We couldn’t load the Feed. Please refresh the page.");
    expect(all(page, "article")).toEqual([]);
  });
});

describe("a post's own page", () => {
  it("gives the post its likes, newest first, and lists its comments, oldest first", async () => {
    await drawPost();
    expect(postsGiven()).toHaveLength(1);
    expect(postsGiven()[0]).toMatchObject({ id: PICK, authorName: "Jordan", isYou: false, viewer: VIEWER });
    expect(postsGiven()[0]!.likes).toEqual({ likers: LIKES_LOADED });
    expect(commentsGiven()).toHaveLength(1);
    expect(commentsGiven()[0]).toMatchObject({ pickId: PICK, author: "Jordan", you: VIEWER, isYourPick: false, now: NOW });
    expect(commentsGiven()[0]!.comments).toEqual(COMMENTS_LOADED);
  });

  it("calls the author “Someone”, with no photo, when their profile can't be seen", async () => {
    await drawPost(GHOSTS_PICK);
    expect(postsGiven()[0]).toMatchObject({ authorId: GHOST.id, authorName: "Someone", authorPhoto: null });
  });

  it("draws the same page as before", async () => {
    expectMarkup("post-page", await drawPost());
  });

  it("gives no likes and no comment box before the reveal", async () => {
    const page = await drawPost(YOUR_NEXT_PICK);
    expect(postsGiven()[0]!.likes).toBeUndefined();
    expect(all(page, "textarea")).toEqual([]);
    expect(wordsOf(page)).toContain("Comments open once it’s revealed.");
    expect(wordsOf(page)).not.toContain("Liked by");
    expectMarkup("post-page-before-reveal", page);
  });

  it("still shows the post, with no comments, when only its comments can't load", async () => {
    database.fail("comments");
    const page = await drawPost();
    expect(all(page, "article")).toHaveLength(1);
    expect(commentsGiven()[0]!.comments).toEqual([]);
    expect(wordsOf(page)).toContain("No comments yet. Start the conversation!");
    expect(wordsOf(page)).toContain("Liked by someone and 2 others");
  });

  it("asks for the post with its likes once and its comments once, with your own login", async () => {
    await drawPost();
    const { picks, comments, likes = 0 } = database.requests();
    expect({ picks, comments, likes }).toEqual({ picks: 1, comments: 1, likes: 0 });
    expectAtMost({ people_cards: 3, comment_like_counts: 1, picks: 1, comments: 1, groups: 1, my_group_streaks: 1, song_pick_counts: 1, post_listen_counts: 1 });
    expectOwnLogin();
  });
});

describe("the Midweek Mix's rack", () => {
  const answerRow = (id: string, by: Person, ago: number) => ({
    ...pickRow(id, by, ago),
    prompt_id: PROMPT.id,
    updated_at: at(ago),
    caption: null,
  });

  beforeEach(() => {
    const on = (answer_id: string) => (row: Record<string, unknown>) => ({ ...row, answer_id });
    database.holds("mix_answers", [answerRow(RILEYS_ANSWER, GHOST, 500), answerRow(SAMS_ANSWER, SAM, 900)]);
    database.holds("mix_comments", COMMENT_ROWS.map(on(SAMS_ANSWER)));
    database.holds("mix_likes", [...LIKE_ROWS.map(on(SAMS_ANSWER)), on(RILEYS_ANSWER)(likeRow(ALEX, 70))]);
    database.holds("mix_views", []);
    database.holds("profiles", [{ id: YOU.id, display_name: YOU.name, avatar_url: YOU.photo, created_at: at(9000) }]);
  });

  it("gives the answers their comments, oldest first, and their likes, newest first", async () => {
    const { rack } = await loadRackAndDetails(PROMPT.id);
    expect(rack).toMatchObject({ status: "ready", you: VIEWER, now: NOW });
    if (rack.status !== "ready") return;
    expect(rack.comments).toEqual(COMMENTS_LOADED.map((comment) => ({ ...comment, answerId: SAMS_ANSWER })));
    const like = (answerId: string, by: Person, ago: number) => ({
      answerId,
      userId: by.id,
      name: by.name,
      photo: by.photo,
      likedAt: minutesAgo(ago),
    });
    expect(rack.likes).toEqual([like(SAMS_ANSWER, YOU, 10), like(SAMS_ANSWER, GHOST, 50), like(RILEYS_ANSWER, ALEX, 70), like(SAMS_ANSWER, SAM, 90)]);
    expect(rack.answers.map(({ id, name, photo }) => ({ id, name, photo }))).toEqual([
      { id: SAMS_ANSWER, name: "Sam", photo: SAM.photo },
      { id: RILEYS_ANSWER, name: "Someone", photo: null },
    ]);
  });

  it("asks for each of them once, with your own login", async () => {
    await loadRackAndDetails(PROMPT.id);
    const { people_cards: names = 0, ...others } = database.requests();
    expect(others).toEqual({ mix_answers: 1, mix_views: 1, mix_comments: 1, mix_likes: 1, mix_comment_like_counts: 1, profiles: 1 });
    expect(names).toBeLessThanOrEqual(3); // of people you aren't connected to
    expectOwnLogin();
  });
});

describe("the “You” pill", () => {
  const isPill = (node: Node) => node.tag === "span" && wordsOf(node) === "You";
  const PILL = "bg-lilac-tint font-medium px-2 py-0.5 rounded-full text-[11px] text-lilac-tint-text";
  const pill = (classes: string) => `<span class="${classes}"> "You"`;

  it("is unchanged on your own profile, beside your name", async () => {
    database.holds("profiles", [{ id: YOU.id, display_name: YOU.name, avatar_url: YOU.photo, created_at: at(9000) }]);
    const page = await draw(ProfilePage, { params: Promise.resolve({ id: YOU.id }) });
    expect(all(page, isPill)).toHaveLength(1);
    const [heading] = all(page, "h1");
    expect(wordsOf(heading!)).toBe("Test Person You");
    expect(outlineOf({ tag: "", attributes: {}, children: all(heading!, isPill) })).toBe(pill(PILL));
  });

  it("is unchanged beside you, and only you, in a group's members", async () => {
    const group = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const member = (by: Person, ago: number) => ({ joined_at: at(ago), profiles: { id: by.id, ...profile(by) } });
    database.holds("groups", [
      { id: group, name: "Uni Crew", colour: "#5fd3a0", invite_code: "ABCD2345", created_by: SAM.id, group_members: [member(YOU, 10), member(SAM, 20)] },
    ]);
    const page = await draw(GroupPage, { params: Promise.resolve({ id: group }), searchParams: Promise.resolve({}) });
    const members = all(page, (node) => "data-member" in node.attributes);
    expect(members.map((one) => [one.attributes["data-member"], all(one, isPill).length])).toEqual([
      [SAM.id, 0],
      [YOU.id, 1],
    ]);
    expect(outlineOf({ tag: "", attributes: {}, children: all(page, isPill) })).toBe(
      pill("bg-lilac-tint font-medium px-2 py-0.5 rounded-full shrink-0 text-[11px] text-lilac-tint-text"),
    );
  });
});
