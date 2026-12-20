// Which comment each reply answers (parentId), filled in wherever comments
// are loaded: the Feed's posts, a post's own page, and the Midweek Mix's
// rack (loadRack). null for an original comment. The database gives it as
// comments.parent_id and mix_comments.parent_id; the generated types have
// both columns.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadRack } from "@/features/mix/load-rack";
import { fake } from "../support/fake-supabase";
import { testUser } from "../support/user";

vi.mock("@/features/reveal/times", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/reveal/times")>()),
  getRevealTimes: async () => ({ now: NOW, previous: PREVIOUS, next: NEXT }),
}));
vi.mock("@/features/people/shared-groups", () => ({ getSharedGroupsByPerson: async () => new Map() }));
vi.mock("@/features/streaks/streaks", () => ({ getStreaks: async () => new Map(), getGroupStreak: async () => 0 }));
vi.mock("@/features/posts/load-song-counts", () => ({ getSongCounts: async () => new Map() }));
vi.mock("@/features/posts/load-listen-counts", () => ({ getListenCounts: async () => new Map() }));
vi.mock("@/features/mix/home-cd", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/mix/home-cd")>()),
  readClock: async () => NOW,
}));

const NOW = Date.parse("2026-12-20T05:00:00Z");
const PREVIOUS = Date.parse("2026-12-20T03:00:00Z");
const NEXT = Date.parse("2026-12-27T03:00:00Z");
const PICK = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const SAM = "56565656-5656-4565-8565-565656565656";
const ALEX = "78787878-7878-4787-8787-787878787878";
const COMMENT = "12121212-1212-4121-8121-121212121212";
const REPLY = "9a9a9a9a-9a9a-49a9-89a9-9a9a9a9a9a9a";

const commentRow = (id: string, userId: string, name: string, parentId: string | null, createdAt: string) => ({
  id,
  pick_id: PICK,
  user_id: userId,
  parent_id: parentId,
  body: `words of ${id}`,
  created_at: createdAt,
  author: { display_name: name, avatar_url: null },
});
const COMMENT_ROWS = [
  commentRow(COMMENT, SAM, "Sam", null, "2026-12-20T03:10:00+00:00"),
  commentRow(REPLY, ALEX, "Alex", COMMENT, "2026-12-20T03:20:00+00:00"),
];

const pickRow = {
  id: PICK,
  user_id: SAM,
  reveal_at: new Date(PREVIOUS).toISOString(),
  track_name: "Mr. Brightside",
  artist_name: "The Killers",
  album_name: "Hot Fuss",
  album_art_url: null,
  album_colour: null,
  spotify_url: "https://open.spotify.com/track/x",
  preview_url: null,
  music: null,
  caption: null,
  author: { display_name: "Sam", avatar_url: null },
  likes: [],
  comments: COMMENT_ROWS,
};

type Props = Record<string, unknown> & { children?: ReactNode };

// Every element in a tree (without calling components) that passes `test`.
function findAll(node: unknown, test: (element: ReactElement<Props>) => boolean, found: ReactElement<Props>[] = []) {
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, test, found);
  } else if (isValidElement<Props>(node)) {
    if (test(node)) found.push(node);
    findAll(node.props.children, test, found);
  }
  return found;
}
const named = (name: string) => (element: ReactElement<Props>) =>
  typeof element.type === "function" && (element.type as { name?: string }).name === name;

const IDS_AND_PARENTS = [
  { id: COMMENT, parentId: null },
  { id: REPLY, parentId: COMMENT },
];
const idsAndParents = (list: { id: string; parentId?: unknown }[]) => list.map(({ id, parentId }) => ({ id, parentId }));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the Feed", () => {
  it("gives each post's comments their parentId: null for a comment, the comment's id for a reply", async () => {
    fake().answer("table:picks", { data: [pickRow] });
    const { default: FeedPage } = await import("@/app/(app)/feed/page");
    const page = FeedPage({ searchParams: Promise.resolve({}) } as never) as ReactNode;
    const [feed] = findAll(page, named("Feed"));
    expect(feed, "the Feed's posts").toBeDefined();
    const loaded = await (feed!.type as (props: Props) => Promise<ReactNode>)(feed!.props);
    const cards = findAll(loaded, named("PostCard"));
    expect(cards).toHaveLength(1);
    const post = cards[0]!.props.post as { comments: { list: { id: string; parentId?: unknown }[] } };
    expect(idsAndParents(post.comments.list)).toEqual(IDS_AND_PARENTS);
  });
});

describe("a post's own page", () => {
  it("gives the post's comments their parentId: null for a comment, the comment's id for a reply", async () => {
    fake().answer("table:picks", { data: pickRow });
    fake().answer("table:comments", { data: COMMENT_ROWS });
    const { default: PostPage } = await import("@/app/(app)/posts/[id]/page");
    const page = PostPage({ params: Promise.resolve({ id: PICK }) } as never) as ReactElement<Props>;
    const post = (await page.props.children) as ReactElement<Props>;
    const loaded = await (post.type as (props: Props) => Promise<ReactNode>)(post.props);
    const [comments] = findAll(loaded, named("PostComments"));
    expect(comments, "the post's comments").toBeDefined();
    expect(idsAndParents(comments!.props.comments as { id: string }[])).toEqual(IDS_AND_PARENTS);
  });
});

describe("the Midweek Mix's rack", () => {
  it("gives each comment its parentId: null for a comment, the comment's id for a reply", async () => {
    const ANSWER = "a0000001-0000-4000-8000-000000000001";
    fake().answer("table:mix_answers", {
      data: [
        {
          id: ANSWER,
          prompt_id: "5b0c6a3e-1f2d-4c3b-9a8e-7d6c5b4a3f21",
          user_id: SAM,
          spotify_track_id: "T-SAM",
          track_name: "Song",
          artist_name: "Artist",
          album_name: "Album",
          album_art_url: null,
          spotify_url: "https://open.spotify.com/track/x",
          preview_url: null,
          album_colour: null,
          music: null,
          caption: null,
          created_at: "2026-12-16T01:00:00+00:00",
          updated_at: "2026-12-16T01:00:00+00:00",
          author: { display_name: "Sam", avatar_url: null },
        },
      ],
    });
    fake().answer("table:mix_comments", {
      data: COMMENT_ROWS.map((row) => ({ ...row, pick_id: undefined, answer_id: ANSWER })),
    });
    fake().answer("table:profiles", {
      data: { id: testUser.id, display_name: "Test Person", avatar_url: null, created_at: "2026-11-30T00:00:00+00:00" },
    });
    const rack = await loadRack("5b0c6a3e-1f2d-4c3b-9a8e-7d6c5b4a3f21");
    expect(rack).toMatchObject({ status: "ready" });
    const comments = rack.status === "ready" ? rack.comments : [];
    expect(idsAndParents(comments)).toEqual(IDS_AND_PARENTS);
  });
});

describe("the generated database types", () => {
  const types = readFileSync(fileURLToPath(new URL("../../../../src/lib/database.types.ts", import.meta.url)), "utf8");
  // A table's Row, Insert and Update blocks (its name, quoted or not, then
  // everything up to its Relationships).
  const table = (name: string) => {
    const start = types.search(new RegExp(`(?<![\\w"])"?${name}"?: \\{\\s*Row:`));
    const relationships = start < 0 ? -1 : types.indexOf("Relationships:", start);
    return start < 0 ? "" : types.slice(start, relationships);
  };

  for (const name of ["comments", "mix_comments"]) {
    it(`have ${name}.parent_id: a uuid or null when read, and optional when adding`, () => {
      const block = table(name);
      expect(block, `the ${name} table`).not.toBe("");
      const [row, insert] = [block.slice(0, block.indexOf("Insert:")), block.slice(block.indexOf("Insert:"), block.indexOf("Update:"))];
      expect(row).toMatch(/"?parent_id"?: string \| null\b/);
      expect(insert).toMatch(/"?parent_id"?\?: string \| null\b/);
    });
  }
});
