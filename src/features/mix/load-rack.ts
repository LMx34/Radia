import "server-only";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/features/auth/current-user";
import { getProfile, listMixAnswers, listMixComments, listMixLikes, listMixViewedIds } from "@/lib/db";
import { loadCommentLikes } from "@/features/reactions/load-comment-likes";
import { loadPeople } from "@/features/reactions/load-people";
import { toAuthor, toComment, toPerson } from "@/features/reactions/rows";
import type { Comment, Person } from "@/features/reactions/types";
import { isExplicitPick, previewSourcesForPick } from "@/lib/music/schema";
import { createClient } from "@/lib/supabase/server";
import { readClock } from "./home-cd";
import type { RackAnswer } from "./rack";

// A comment on one of the answers.
export type RackComment = Comment & { answerId: string };

// A like on an answer, as the heart and the "Likes" sheet show it. `name`
// is null for someone who couldn't be looked up; they still count.
export type RackLike = {
  answerId: string;
  userId: string;
  name: string | null;
  photo: string | null;
  relation?: Person["relation"]; // their link to you
  likedAt: number; // milliseconds since 1970
};

// The prompt's answers as the rack shows them, with their comments and who
// you are:
// - "error": something couldn't be read;
// - "ready": the answers you may read (oldest first), the comments on them
//   (oldest first), the likes on them you may see (newest first), you, and
//   the server's clock.
export type LoadedRack =
  | { status: "error" }
  | {
      status: "ready";
      answers: RackAnswer[];
      comments: RackComment[];
      likes: RackLike[]; // newest first
      you: { id: string; name: string; photo: string | null };
      now: number;
    };

// What the player needs about an answer that the rack itself doesn't: its
// caption, the previews to try (in order) and its Spotify link.
export type AnswerDetails = { caption: string | null; previewSources: string[]; spotifyUrl: string };

// Reads as the signed-in person, so the database decides what's readable
// (your people's answers, once the prompt has opened). Render
// it inside <Suspense>.
export async function loadRack(promptId: string): Promise<LoadedRack> {
  return (await loadRackAndDetails(promptId)).rack;
}

// The rack, and each answer's details by answer ID (empty when it's an error).
export async function loadRackAndDetails(
  promptId: string,
): Promise<{ rack: LoadedRack; details: Record<string, AnswerDetails> }> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  try {
    const db = await createClient();
    const rows = await listMixAnswers(db, promptId);
    const ids = rows.map((row) => row.id);
    const [viewed, comments, likes, profile, now] = await Promise.all([
      listMixViewedIds(db, ids),
      listMixComments(db, ids),
      listMixLikes(db, ids),
      getProfile(db, user.id).catch(() => null),
      readClock(),
    ]);
    const [people, commentLikes] = await Promise.all([
      loadPeople(db, [...likes, ...comments].map(({ user_id }) => user_id)),
      loadCommentLikes(db, "mix_comment_like_counts", comments.map((comment) => comment.id)),
    ]);
    const seen = new Set(viewed);

    const details: Record<string, AnswerDetails> = {};
    for (const row of rows) {
      details[row.id] = {
        caption: row.caption,
        previewSources: previewSourcesForPick(row),
        spotifyUrl: row.spotify_url,
      };
    }

    return {
      rack: {
        status: "ready",
        answers: rows.map((row) => ({
          id: row.id,
          userId: row.user_id,
          ...toAuthor(row.author),
          trackId: row.spotify_track_id,
          title: row.track_name,
          artist: row.artist_name,
          albumArt: row.album_art_url,
          explicit: isExplicitPick(row),
          createdAt: Date.parse(row.created_at),
          mine: row.user_id === user.id,
          viewed: seen.has(row.id),
        })),
        comments: comments.map((comment) => ({ ...toComment(comment, people, commentLikes), answerId: comment.answer_id })),
        likes: likes
          .map((like) => {
            const { id: userId, name, photo, relation } = toPerson(like.user_id, like.author, people);
            return { answerId: like.answer_id, userId, name, photo, relation, likedAt: Date.parse(like.created_at) };
          })
          .sort((a, b) => b.likedAt - a.likedAt),
        you: {
          id: user.id,
          name: profile?.display_name ?? user.displayName,
          photo: profile ? profile.avatar_url : user.photo,
        },
        now,
      },
      details,
    };
  } catch (error) {
    console.error("Loading the Midweek Mix answers failed:", error instanceof Error ? error.message : error);
    return { rack: { status: "error" }, details: {} };
  }
}
