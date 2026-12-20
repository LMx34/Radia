// Loading the rack for the pop-out (loadRack in src/features/mix/load-rack.ts),
// as the signed-in person: the prompt's answers (with who gave them), which of
// them you've viewed, their comments, their likes (every like the database
// lets you read, newest first, with each liker's name and photo, or none for
// someone you can't see), and who you are. "error" if any read fails; with no
// answers, nothing further is read.
//
// The likes are read from mix_likes as the signed-in person. The pretend
// rows carry the liker's name and photo embedded both as `liker` and as
// `author` (as Feed likes and mix comments name them), so the test doesn't fix
// which name the query gives the embed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadRack, loadRackAndDetails } from "@/features/mix/load-rack";
import { fake } from "../support/fake-supabase";
import { signIn, signOut, testUser } from "../support/user";
import { filtersOn } from "../lib/db/helpers";
import { answerLikeSupabase, PROMPT, rejection, songData, WEDNESDAY_NOON } from "./answer-kit";
import { answerWithAuthor, commentWithAuthor } from "./rack-kit";

const ANSWERS = "table:mix_answers";
const VIEWS = "table:mix_views";
const COMMENTS = "table:mix_comments";
const LIKES = "table:mix_likes";
const PROFILES = "table:profiles";
const FAILURE = { code: "XX000", message: "the database is down" };

// The server's secret key must never be used here: count any use of it.
const secretKey = vi.hoisted(() => ({ used: 0 }));
vi.mock("@/lib/supabase/admin", async () => {
  const { fake } = await import("../support/fake-supabase");
  return {
    createAdminClient: () => {
      secretKey.used += 1;
      return fake().client;
    },
  };
});

const SAM = "00000001-0000-4000-8000-000000000001";
const GHOST = "00000002-0000-4000-8000-000000000002";
const A_SAM = "a0000001-0000-4000-8000-000000000001";
const A_YOU = "a0000002-0000-4000-8000-000000000002";
const A_GHOST = "a0000003-0000-4000-8000-000000000003";

const samAnswer = answerWithAuthor(A_SAM, SAM, "Sam", {
  spotify_track_id: "T-SAM",
  track_name: "Sam's Song",
  artist_name: "Sam's Artist",
  album_art_url: "https://i.scdn.co/image/sam",
  music: songData({ explicit: true }),
  created_at: "2026-12-16T02:00:00+00:00",
});
const yourAnswer = answerWithAuthor(A_YOU, testUser.id, "Test Person", {
  spotify_track_id: "T-YOU",
  track_name: "Your Song",
  album_art_url: null,
  created_at: "2026-12-16T03:00:00+00:00",
});
const ghostAnswer = answerWithAuthor(A_GHOST, GHOST, null, {
  spotify_track_id: "T-GHOST",
  created_at: "2026-12-16T04:00:00+00:00",
});

const COMMENT_ROWS = [
  commentWithAuthor("c1", A_SAM, SAM, "Sam", "2026-12-16T05:00:00+00:00", "First"),
  commentWithAuthor("c2", A_SAM, GHOST, null, "2026-12-16T06:00:00+00:00", "Second\n\nline"),
];

// A like as the database gives it back, with the liker embedded (null for
// someone whose profile you can't see).
function likeRow(answerId: string, userId: string, name: string | null, createdAt: string) {
  const profile = name === null ? null : { display_name: name, avatar_url: `${userId}/face.jpg` };
  return { answer_id: answerId, user_id: userId, created_at: createdAt, liker: profile, author: profile };
}

const ALEX = "00000003-0000-4000-8000-000000000003";

// Given out of order, so the result's order is the code's own.
const LIKE_ROWS = [
  likeRow(A_SAM, testUser.id, "Test Person", "2026-12-16T07:00:00+00:00"),
  likeRow(A_YOU, SAM, "Sam", "2026-12-16T09:00:00+00:00"),
  likeRow(A_SAM, GHOST, null, "2026-12-16T06:30:00+00:00"),
  likeRow(A_YOU, ALEX, "Alex", "2026-12-16T08:00:00+00:00"),
];

// The same likes as loadRack gives them: newest first.
const LIKES_LOADED = [
  { answerId: A_YOU, userId: SAM, name: "Sam", photo: `${SAM}/face.jpg`, likedAt: Date.parse("2026-12-16T09:00:00+00:00") },
  { answerId: A_YOU, userId: ALEX, name: "Alex", photo: `${ALEX}/face.jpg`, likedAt: Date.parse("2026-12-16T08:00:00+00:00") },
  {
    answerId: A_SAM,
    userId: testUser.id,
    name: "Test Person",
    photo: `${testUser.id}/face.jpg`,
    likedAt: Date.parse("2026-12-16T07:00:00+00:00"),
  },
  { answerId: A_SAM, userId: GHOST, name: null, photo: null, likedAt: Date.parse("2026-12-16T06:30:00+00:00") },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WEDNESDAY_NOON);
  vi.spyOn(console, "error").mockImplementation(() => {});
  secretKey.used = 0;
  answerLikeSupabase(fake());
  fake().answer(ANSWERS, { data: [samAnswer, yourAnswer, ghostAnswer] });
  fake().answer(VIEWS, { data: [{ answer_id: A_SAM }] });
  fake().answer(COMMENTS, { data: COMMENT_ROWS });
  fake().answer(LIKES, { data: LIKE_ROWS });
  fake().answer(PROFILES, {
    data: [{ id: testUser.id, display_name: "Tess Profile", avatar_url: "me/face.jpg", created_at: "2026-11-30T00:00:00+00:00" }],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("loadRack", () => {
  it("sends logged-out visitors to log in", async () => {
    signOut();
    expect(await rejection(loadRack(PROMPT.id))).toEqual(expect.objectContaining({ url: "/login" }));
  });

  it("is \"ready\" with the answers, the comments, the likes, who you are and the server's clock", async () => {
    expect(await loadRack(PROMPT.id)).toEqual({
      status: "ready",
      answers: [
        {
          id: A_SAM,
          userId: SAM,
          name: "Sam",
          photo: `${SAM}/face.jpg`,
          trackId: "T-SAM",
          title: "Sam's Song",
          artist: "Sam's Artist",
          albumArt: "https://i.scdn.co/image/sam",
          explicit: true,
          createdAt: Date.parse("2026-12-16T02:00:00+00:00"),
          mine: false,
          viewed: true,
        },
        {
          id: A_YOU,
          userId: testUser.id,
          name: "Test Person",
          photo: `${testUser.id}/face.jpg`,
          trackId: "T-YOU",
          title: "Your Song",
          artist: "The Killers",
          albumArt: null,
          explicit: false,
          createdAt: Date.parse("2026-12-16T03:00:00+00:00"),
          mine: true,
          viewed: false,
        },
        expect.objectContaining({ id: A_GHOST, userId: GHOST, mine: false, viewed: false }),
      ],
      comments: [
        {
          id: "c1",
          answerId: A_SAM,
          authorId: SAM,
          name: "Sam",
          photo: `${SAM}/face.jpg`,
          body: "First",
          postedAt: Date.parse("2026-12-16T05:00:00+00:00"),
          parentId: null,
          gif: null,
        },
        {
          id: "c2",
          answerId: A_SAM,
          authorId: GHOST,
          name: null,
          photo: null,
          body: "Second\n\nline",
          postedAt: Date.parse("2026-12-16T06:00:00+00:00"),
          parentId: null,
          gif: null,
        },
      ],
      likes: LIKES_LOADED,
      you: { id: testUser.id, name: "Tess Profile", photo: "me/face.jpg" },
      now: WEDNESDAY_NOON,
    });
  });

  it("calls an answer's author \"Someone\" when they can't be read, with no photo", async () => {
    const result = await loadRack(PROMPT.id);
    expect(result).toMatchObject({ status: "ready" });
    if (result.status !== "ready") return;
    const ghost = result.answers.find((answer) => answer.id === A_GHOST);
    expect(ghost).toMatchObject({ name: "Someone", photo: null });
  });

  it("marks as yours the answers whose author is the signed-in person", async () => {
    signIn({ id: SAM });
    const result = await loadRack(PROMPT.id);
    expect(result).toMatchObject({ status: "ready" });
    if (result.status !== "ready") return;
    expect(result.answers.map((answer) => [answer.id, answer.mine])).toEqual([
      [A_SAM, true],
      [A_YOU, false],
      [A_GHOST, false],
    ]);
  });

  it("reads the prompt's answers, then your views and the comments of exactly those answers", async () => {
    await loadRack(PROMPT.id);
    expect(filtersOn(fake(), ANSWERS)).toEqual({ prompt_id: PROMPT.id });
    const wanted = [A_SAM, A_YOU, A_GHOST];
    expect(fake().callsFor(VIEWS).find((call) => call.method === "in")?.args).toEqual(["answer_id", wanted]);
    expect(fake().callsFor(COMMENTS).find((call) => call.method === "in")?.args).toEqual(["answer_id", wanted]);
  });

  it("reads as the signed-in person, never with the server's secret key", async () => {
    expect(await loadRack(PROMPT.id)).toMatchObject({ status: "ready" });
    expect(secretKey.used).toBe(0);
  });

  it("is \"ready\" with nothing in it when there are no answers, and reads neither views nor comments", async () => {
    fake().answer(ANSWERS, { data: [] });
    expect(await loadRack(PROMPT.id)).toEqual({
      status: "ready",
      answers: [],
      comments: [],
      likes: [],
      you: { id: testUser.id, name: "Tess Profile", photo: "me/face.jpg" },
      now: WEDNESDAY_NOON,
    });
    expect(fake().wasCalled(VIEWS)).toBe(false);
    expect(fake().wasCalled(COMMENTS)).toBe(false);
  });

  it("is \"error\" when the answers can't be read", async () => {
    fake().answer(ANSWERS, { error: FAILURE });
    expect(await loadRack(PROMPT.id)).toEqual({ status: "error" });
  });

  it("is \"error\" when your views can't be read", async () => {
    fake().answer(VIEWS, { error: FAILURE });
    expect(await loadRack(PROMPT.id)).toEqual({ status: "error" });
  });

  it("is \"error\" when the comments can't be read", async () => {
    fake().answer(COMMENTS, { error: FAILURE });
    expect(await loadRack(PROMPT.id)).toEqual({ status: "error" });
  });
});

describe("loadRack's likes", () => {
  it("gives every like the database lets you read on the loaded answers, newest first", async () => {
    const result = await loadRack(PROMPT.id);
    expect(result).toMatchObject({ status: "ready", likes: LIKES_LOADED });
  });

  it("gives each liker's name and photo, and none for someone you can no longer see (who still counts)", async () => {
    const result = await loadRack(PROMPT.id);
    expect(result).toMatchObject({ status: "ready" });
    const likes = result.status === "ready" ? result.likes : [];
    expect(likes.find((like) => like.userId === SAM)).toEqual({
      answerId: A_YOU,
      userId: SAM,
      name: "Sam",
      photo: `${SAM}/face.jpg`,
      likedAt: Date.parse("2026-12-16T09:00:00+00:00"),
    });
    expect(likes.find((like) => like.userId === GHOST)).toEqual({
      answerId: A_SAM,
      userId: GHOST,
      name: null,
      photo: null,
      likedAt: Date.parse("2026-12-16T06:30:00+00:00"),
    });
    expect(likes.filter((like) => like.answerId === A_SAM)).toHaveLength(2);
  });

  it("orders likes by when they were made, newest first, whatever order they're read in", async () => {
    fake().answer(LIKES, { data: [...LIKE_ROWS].reverse() });
    const result = await loadRack(PROMPT.id);
    expect(result).toMatchObject({ status: "ready" });
    const likes = result.status === "ready" ? result.likes : [];
    expect(likes.map((like) => like.likedAt)).toEqual(LIKES_LOADED.map((like) => like.likedAt));
  });

  it("reads the likes as the signed-in person, never with the server's secret key", async () => {
    expect(await loadRack(PROMPT.id)).toMatchObject({ status: "ready", likes: LIKES_LOADED });
    expect(fake().wasCalled(LIKES)).toBe(true);
    expect(secretKey.used).toBe(0);
  });

  it("comes with the rack in loadRackAndDetails too, so the stories have them on first view", async () => {
    const { rack } = await loadRackAndDetails(PROMPT.id);
    expect(rack).toMatchObject({ status: "ready", likes: LIKES_LOADED });
  });
});
