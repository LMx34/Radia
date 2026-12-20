// GIF comments when loading the rack (loadRack in src/features/mix/load-rack.ts):
// each comment's `gif` is filled in from its saved gif_id, gif_title,
// gif_width and gif_height, or null for a comment without a GIF.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadRack } from "@/features/mix/load-rack";
import { fake } from "../support/fake-supabase";
import { testUser } from "../support/user";
import { answerLikeSupabase, PROMPT, songData, WEDNESDAY_NOON } from "./answer-kit";
import { answerWithAuthor, commentWithAuthor } from "./rack-kit";

const SAM = "00000001-0000-4000-8000-000000000001";
const GHOST = "00000002-0000-4000-8000-000000000002";
const A_SAM = "a0000001-0000-4000-8000-000000000001";

const withGif = (row: ReturnType<typeof commentWithAuthor>, gif: Record<string, unknown>) => ({ ...row, ...gif });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WEDNESDAY_NOON);
  vi.spyOn(console, "error").mockImplementation(() => {});
  answerLikeSupabase(fake());
  fake().answer("table:mix_answers", {
    data: [answerWithAuthor(A_SAM, SAM, "Sam", { spotify_track_id: "T-SAM", music: songData(), created_at: "2026-12-16T02:00:00+00:00" })],
  });
  fake().answer("table:mix_views", { data: [] });
  fake().answer("table:mix_likes", { data: [] });
  fake().answer("table:profiles", {
    data: [{ id: testUser.id, display_name: "Test Person", avatar_url: null, created_at: "2026-11-30T00:00:00+00:00" }],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("loadRack's GIF comments", () => {
  it("fills in each comment's GIF from its saved ID, title, width and height, and null without one", async () => {
    fake().answer("table:mix_comments", {
      data: [
        withGif(commentWithAuthor("g1", A_SAM, SAM, "Sam", "2026-12-16T05:00:00+00:00", ""), {
          gif_id: "3o7TKtnuHOHHUjR38Y",
          gif_title: "Dance Party GIF",
          gif_width: 480,
          gif_height: 270,
        }),
        withGif(commentWithAuthor("g2", A_SAM, SAM, "Sam", "2026-12-16T05:30:00+00:00", "words too", "g1"), {
          gif_id: "xT9IgG50Fb7Mi0prBC",
          gif_title: null,
          gif_width: 200,
          gif_height: 200,
        }),
        withGif(commentWithAuthor("g3", A_SAM, GHOST, null, "2026-12-16T06:00:00+00:00", "Just words"), {
          gif_id: null,
          gif_title: null,
          gif_width: null,
          gif_height: null,
        }),
      ],
    });
    const result = await loadRack(PROMPT.id);
    expect(result).toMatchObject({ status: "ready" });
    const comments = result.status === "ready" ? result.comments : [];
    expect(comments.map((comment) => ({ id: comment.id, body: comment.body, parentId: comment.parentId, gif: comment.gif }))).toEqual([
      { id: "g1", body: "", parentId: null, gif: { id: "3o7TKtnuHOHHUjR38Y", title: "Dance Party GIF", width: 480, height: 270 } },
      { id: "g2", body: "words too", parentId: "g1", gif: { id: "xT9IgG50Fb7Mi0prBC", title: null, width: 200, height: 200 } },
      { id: "g3", body: "Just words", parentId: null, gif: null },
    ]);
  });
});
