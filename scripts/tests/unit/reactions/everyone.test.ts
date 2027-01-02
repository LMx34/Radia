// Everyone who likes or comments shows by name and photo, leads to their
// profile, and is marked if they aren't your friend: on the Feed, on a post's
// own page and in the Midweek Mix. Each is loaded for real from a pretend
// database (./database.ts), then tapped (./screen.ts), so the tests don't fix
// how names get from one to the other.
//
// As the database's rules leave it, the profiles of people you aren't
// connected to can't be read with their likes and comments: only
// people_cards() gives their name, photo and link to you. Which look marks
// them ("+ Add" or a colour) is left open.
import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadRackAndDetails } from "@/features/mix/load-rack";
import type { Post } from "@/features/posts/card";
import type { PostComments } from "@/features/posts/comments";
import type { Found } from "../posts/hooks-kit";
import { signIn } from "../support/user";
import { database, Refusal } from "./database";
import { tapping } from "./loaded";
import { ALEX, CASEY, COVER, GHOST, JORDAN, minutesAgo, PICK, PROMPT, REVEALED, RILEY, SAM, SAMS_ANSWER, YOU } from "./people";
import { feedPost, freshScreen, postPage, stories, type Screen } from "./screen";

vi.mock("react", async (original) => (await import("./loaded")).withHooksOnceTapping(await original()));
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  flushSync: (callback: () => unknown) => callback(),
  createPortal: (children: ReactNode) => children,
}));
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
      given.comments.push(props.comments);
      return draw(real.PostComments, props);
    },
  };
});
vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("next/link", async () => ({ default: (await import("./stand-ins")).Link }));
vi.mock("next/image", async () => ({ default: (await import("./stand-ins")).Picture }));
vi.mock("next/navigation", async () => (await import("./stand-ins")).navigation);
vi.mock("next/font/google", () => ({ Bebas_Neue: () => ({ className: "bebas", style: {} }) }));
vi.mock("@/components/bottom-sheet", async () => (await import("./stand-ins")).bottomSheet);
vi.mock("@/components/confirm-sheet", async () => (await import("./stand-ins")).confirmSheet);

const { default: FeedPage } = await import("@/app/(app)/feed/page");
const { default: PostPage } = await import("@/app/(app)/posts/[id]/page");

// Sam's your friend and Riley's in a group with you. You can't read the
// others' profiles: Casey has unfriended you, Alex has asked to be your
// friend, you've asked Theo, and the ghost can't be looked up at all.
const THEO = { id: "12121212-3434-4121-8121-121212121212", name: "Theo", photo: "theo/face.jpg" };
type Person = { id: string; name: string | null; photo: string | null };
const card = (person: Person, relation: string) => ({ person_id: person.id, person_name: person.name, person_photo: person.photo, relation });
const CARDS = [card(SAM, "friend"), card(JORDAN, "friend"), card(RILEY, "none"), card(CASEY, "none"), card(ALEX, "received"), card(THEO, "sent"), card(YOU, "none")];
const readable = [SAM, JORDAN, RILEY, YOU].map(({ id }) => id);
const profile = (person: Person) => (readable.includes(person.id) ? { display_name: person.name, avatar_url: person.photo } : null);

// people_cards() as the database has it: only those asked about, 200 at most.
const cardsFor = (cards: ReturnType<typeof card>[]) => (asked: { person_ids: string[] }) => {
  if (asked.person_ids.length > 200) throw new Refusal("22023");
  return cards.filter((one) => asked.person_ids.includes(one.person_id));
};

const at = (minutes: number) => new Date(minutesAgo(minutes)).toISOString();
const like = (by: Person, ago: number) => ({ user_id: by.id, created_at: at(ago), profiles: profile(by) });
const comment = (id: string, by: Person, body: string, ago: number, parent_id: string | null = null) => ({
  id,
  user_id: by.id,
  parent_id,
  body,
  created_at: at(ago),
  gif_id: null,
  gif_title: null,
  gif_width: null,
  gif_height: null,
  profiles: profile(by),
});
const LIKES = [CASEY, SAM, YOU, GHOST, RILEY, ALEX, THEO].map((by, index) => like(by, index + 1));
const COMMENTS = [
  comment("c-sam", SAM, "Such a good song", 90),
  comment("r-theo", THEO, "Agreed, on repeat", 80, "c-sam"),
  comment("c-you", YOU, "Never heard this before", 70),
  comment("c-ghost", GHOST, "Words from the past", 60),
  comment("c-alex", ALEX, "Instant classic", 50),
  comment("c-riley", RILEY, "Turn it up", 40),
  comment("c-casey", CASEY, "On in the car", 30),
];

function hold({ likes = LIKES, comments = COMMENTS } = {}) {
  const song = {
    created_at: at(2000),
    spotify_track_id: "track",
    track_name: "HUMBLE.",
    artist_name: "Kendrick Lamar",
    album_name: "DAMN.",
    album_art_url: COVER,
    album_colour: null,
    spotify_url: "https://open.spotify.com/track/x",
    preview_url: null,
    music: null,
    caption: null,
  };
  database.holds("picks", [{ ...song, id: PICK, user_id: JORDAN.id, reveal_at: REVEALED, profiles: profile(JORDAN), comments, likes }]);
  database.holds("comments", comments.map((row) => ({ ...row, pick_id: PICK })));
  database.holds("likes", likes.map((row) => ({ ...row, pick_id: PICK })));
  database.holds("mix_answers", [{ ...song, id: SAMS_ANSWER, user_id: JORDAN.id, prompt_id: PROMPT.id, updated_at: at(2000), profiles: profile(JORDAN) }]);
  database.holds("mix_comments", comments.map((row) => ({ ...row, answer_id: SAMS_ANSWER })));
  database.holds("mix_likes", likes.map((row) => ({ ...row, answer_id: SAMS_ANSWER })));
  database.holds("mix_views", []);
}

beforeEach(() => {
  freshScreen();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  signIn({ photo: YOU.photo });
  database.reset();
  database.holds("profiles", [{ id: YOU.id, display_name: YOU.name, avatar_url: YOU.photo, created_at: at(9000) }]);
  database.gives("people_cards", cardsFor(CARDS));
  hold();
});

// Draws a page as the server does, and gives back what its post was given.
async function load(Page: unknown, props: Record<string, unknown>) {
  tapping.on = false;
  given.posts.length = 0;
  given.comments.length = 0;
  const stream = await renderToReadableStream(createElement(Page as never, props as never), { onError: () => {} });
  await stream.allReady;
  await new Response(stream).text();
  tapping.on = true;
  expect(given.posts, "the post is there").toHaveLength(1);
  return given.posts[0] as Post;
}
const loadFeed = () => load(FeedPage, { searchParams: Promise.resolve({}) });
const loadPost = () => load(PostPage, { params: Promise.resolve({ id: PICK }) });

const part = (name: string) => (found: Found) => found.props["data-part"] === name;
const isLikedBy = (found: Found) => found.type === "button" && "data-liked-by" in found.props;
const isPreview = (found: Found) => "data-comments-preview" in found.props;
const isLink = (found: Found) => found.type === "a";
const likeRow = (name: string, view: Screen) => (found: Found) => found.type === "li" && view.text(found).includes(name);

const openLikes = (view: Screen, button: (found: Found) => boolean) => {
  view.tap(button);
  return view;
};
const openReplies = (view: Screen) => {
  view.tap(part("view-replies"));
  return view;
};
const moved = vi.fn();
async function loadStory() {
  tapping.on = false;
  const { rack } = await loadRackAndDetails(PROMPT.id);
  tapping.on = true;
  expect(rack.status).toBe("ready");
  const { answers, comments, likes } = rack as Extract<typeof rack, { status: "ready" }>;
  moved.mockReset();
  return stories({ queue: answers, comments, likes, onIndex: moved, onRack: moved });
}

const PLACES: [place: string, likes: () => Promise<Screen>, comments: () => Promise<Screen>][] = [
  [
    "a post on the Feed",
    async () => openLikes(feedPost({ likes: (await loadFeed()).likes }), isLikedBy),
    async () => {
      const view = feedPost({ comments: (await loadFeed()).comments });
      view.tap((found) => found.props["data-action"] === "comments");
      return openReplies(view);
    },
  ],
  [
    "a post's own page",
    async () => openLikes(postPage({ likes: (await loadPost()).likes }), isLikedBy),
    async () => {
      await loadPost();
      return openReplies(postPage({ comments: given.comments[0] as ComponentProps<typeof PostComments>["comments"] }));
    },
  ],
  ["the Midweek Mix", async () => openLikes(await loadStory(), part("like-count")), async () => openReplies(await loadStory())],
];

// The people marked as not a friend, as the words on their row.
const isMarked = (found: Found) => found.props["data-not-friend"] != null;
const isSheet = (found: Found) => found.props["data-sheet"] === "Likes";
const saysNotAFriend = (found: Found) => /not a friend/i.test(renderToStaticMarkup(createElement(found.type, found.props as object)));

// Where a row's links lead, and whether its name and its photo are in them.
function leadsTo(view: Screen, row: (found: Found) => boolean, person: Person) {
  const links = view.inside(row, isLink);
  const inThem = links.map((link) => renderToStaticMarkup(link.props.children)).join("");
  return {
    to: [...new Set(links.map((link) => link.props.href))],
    name: inThem.includes(person.name!),
    photo: person.photo === null || inThem.includes(person.photo),
  };
}
const toProfile = (person: Person) => ({ to: [`/people/${person.id}`], name: true, photo: true });

describe.each(PLACES)("on %s", (_place, openLikesOf, openCommentsOf) => {
  it("everyone who liked it is listed by name, and only someone who can't be looked up is “Someone”", async () => {
    const names = (await openLikesOf()).likers();
    const expected = ["Casey", "Sam", "Test Person", "Someone", "Riley", "Alex", "Theo"];
    expect(names).toEqual(expected.map((name) => expect.stringContaining(name)));
  });

  it("everyone who commented or replied shows by name", async () => {
    const said = (await openCommentsOf()).comments();
    expect(said).toHaveLength(COMMENTS.length);
    for (const [name, body] of [
      ["Sam", "Such a good song"],
      ["Theo", "Agreed, on repeat"],
      ["Test Person", "Never heard this before"],
      ["Someone", "Words from the past"],
      ["Alex", "Instant classic"],
      ["Riley", "Turn it up"],
      ["Casey", "On in the car"],
    ]) {
      expect(said.find((one) => one.includes(body!)), body).toContain(name);
    }
  });

  it("each name and photo in the likes leads to their profile, connected to you or not", async () => {
    const view = await openLikesOf();
    for (const person of [CASEY, SAM, RILEY, ALEX, THEO]) {
      expect(view.likers().join(), person.name).toContain(person.name);
      expect(leadsTo(view, likeRow(person.name, view), person), person.name).toEqual(toProfile(person));
    }
  });

  it("each name and photo in the comments leads to their profile, connected to you or not", async () => {
    const view = await openCommentsOf();
    for (const [person, body] of [
      [SAM, "Such a good song"],
      [THEO, "Agreed, on repeat"],
      [ALEX, "Instant classic"],
      [RILEY, "Turn it up"],
      [CASEY, "On in the car"],
    ] as const) {
      expect(leadsTo(view, view.row(body), person), person.name).toEqual(toProfile(person));
    }
  });

  it("likes are marked for everyone who isn't your friend, group-mates included, and never for friends or you", async () => {
    const view = await openLikesOf();
    const marked = view.inside(isSheet, isMarked);
    expect(marked.map(view.text)).toEqual(["Casey", "Riley", "Alex", "Theo"].map((name) => expect.stringContaining(name)));
    expect(marked.every(saysNotAFriend), "screen readers are told").toBe(true);
    for (const name of ["Sam", "Test Person"]) expect(saysNotAFriend(view.find(likeRow(name, view))), name).toBe(false);
  });

  it("comments and replies are marked the same way", async () => {
    const view = await openCommentsOf();
    const names = ["Theo", "Alex", "Riley", "Casey"];
    const marked = view.all(isMarked);
    expect(marked.map(view.text)).toEqual(names.map((name) => expect.stringContaining(name)));
    expect(marked.every(saysNotAFriend), "screen readers are told").toBe(true);
    for (const body of ["Such a good song", "Never heard this before"]) expect(saysNotAFriend(view.find(view.row(body))), body).toBe(false);
  });

  it("still shows when names can't be loaded, with “Someone” for strangers and your people named", async () => {
    expect((await openLikesOf()).likers()[0]).toContain("Casey");
    freshScreen();
    database.fail("people_cards");
    const likers = (await openLikesOf()).likers();
    expect(likers).toHaveLength(LIKES.length);
    expect([likers[0], likers[1]]).toEqual([expect.stringContaining("Someone"), expect.stringContaining("Sam")]);
    freshScreen();
    const said = (await openCommentsOf()).comments();
    expect(said.find((one) => one.includes("On in the car"))).toContain("Someone");
    expect(said.find((one) => one.includes("Such a good song"))).toContain("Sam");
  });

  it("names everyone when more than 200 people liked it, asking about 200 at most at a time", async () => {
    const many = Array.from({ length: 205 }, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      name: `Fan ${index}`,
      photo: null,
    }));
    hold({ likes: many.map((by, index) => like(by, index + 1)), comments: [] });
    database.gives("people_cards", cardsFor(many.map((one) => card(one, "none"))));
    const names = (await openLikesOf()).likers();
    expect(names).toHaveLength(205);
    expect(names.filter((name) => !name.includes("Fan"))).toEqual([]);
  });
});

describe("a post's lines on the Feed", () => {
  it("“Liked by” names your friend before anyone else, and is still one button", async () => {
    const view = feedPost({ likes: (await loadFeed()).likes });
    const line = view.text(view.find(isLikedBy, "“Liked by”"));
    expect(line).toMatch(/Liked by Sam\b.* and 6 others$/);
    expect(view.inside(isLikedBy, (found) => ["a", "button"].includes(found.type))).toEqual([]);
  });

  it("“Liked by” names someone who isn't your friend when no friend liked it", async () => {
    hold({ likes: [like(YOU, 1), like(CASEY, 2)], comments: [] });
    const view = feedPost({ likes: (await loadFeed()).likes });
    expect(view.text(view.find(isLikedBy, "“Liked by”"))).toMatch(/Liked by Casey\b.* and 1 other$/);
  });

  it("the most liked comments name whoever wrote them, and are still one button", async () => {
    database.gives("comment_like_counts", [
      { comment_id: "c-casey", likes: 1, liked_by_you: false, liked_by_author: false },
      { comment_id: "c-riley", likes: 2, liked_by_you: false, liked_by_author: false },
    ]);
    const view = feedPost({ comments: (await loadFeed()).comments });
    const line = view.text(view.find(isPreview, "the latest comments"));
    expect(line).toMatch(/Riley\b.*Turn it up.*Casey\b.*On in the car.*View all 7 comments/);
    expect(view.inside(isPreview, (found) => ["a", "button"].includes(found.type))).toEqual([]);
  });
});

describe("a name in the Midweek Mix", () => {
  // Leaves for the profile as any link does, so Back returns to the Mix.
  function expectToLeave(view: Screen, link: (found: Found) => boolean) {
    expect(view.has(link)).toBe(true);
    const prevented = vi.fn();
    view.tap(link, { preventDefault: prevented });
    expect(prevented).not.toHaveBeenCalled();
    expect(moved).not.toHaveBeenCalled();
  }
  const isCasey = (found: Found) => isLink(found) && found.props.href === `/people/${CASEY.id}`;

  it("leaves the story for their profile from the likes, without moving the story on or taking the Mix's place", async () => {
    const view = openLikes(await loadStory(), part("like-count"));
    moved.mockReset();
    expectToLeave(view, isCasey);
    expect(view.all(isCasey).filter((link) => link.props.replace)).toEqual([]);
  });

  it("leaves the story for their profile from the comments, without moving the story on or taking the Mix's place", async () => {
    const view = await loadStory();
    expectToLeave(view, isCasey);
    expect(view.all(isCasey).filter((link) => link.props.replace)).toEqual([]);
  });
});
