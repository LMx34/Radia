import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { BackLink } from "@/features/navigation/back-link";
import { GoldenRecordChoice } from "@/features/golden-record/choice";
import { getGoldenWeek } from "@/features/golden-record/load";
import { PostCard } from "@/features/posts/card";
import { CommentsSection, PostComments } from "@/features/posts/comments";
import { toPost } from "@/features/posts/to-post";
import { loadCommentLikes } from "@/features/reactions/load-comment-likes";
import { loadPeople } from "@/features/reactions/load-people";
import { toComment } from "@/features/reactions/rows";
import { getCurrentUser } from "@/features/auth/current-user";
import { isUuid } from "@/lib/ids";
import { describeRevealTime, getRevealTimes } from "@/features/reveal/times";
import { getSharedGroupsByPerson } from "@/features/people/shared-groups";
import { getSongCounts } from "@/features/posts/load-song-counts";
import { getListenCounts } from "@/features/posts/load-listen-counts";
import { withLatestWeek } from "@/features/posts/song-counts";
import { createClient } from "@/lib/supabase/server";
import { getPost, listComments, orElse } from "@/lib/db";

export const metadata: Metadata = { title: "Post" };

// One pick on its own page, with its likes and comments, for links from
// elsewhere (on the Feed, comments open in a sheet instead). "← Back" returns
// to where you came from in Radia, or to the Feed if you arrived by a link.
// The database only lets people see someone else's pick (and its comments)
// once it's revealed.
export default function PostPage({ params }: PageProps<"/posts/[id]">) {
  return (
    <Suspense
      fallback={<div className="aspect-[3/4] rounded-[18px] bg-surface motion-safe:animate-pulse" />}
    >
      {params.then(({ id }) => (
        <Post id={id} />
      ))}
    </Suspense>
  );
}

async function Post({ id }: { id: string }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isUuid(id)) notFound();

  const { now, previous } = await getRevealTimes();
  const supabase = await createClient();
  const [{ row, golden }, comments, sharedGroups, songCounts, listenCounts] = await Promise.all([
    // A post that can't be loaded is "not found", as one you can't see is.
    // With it, its week's golden records (nothing until it's revealed).
    getPost(supabase, id)
      .catch(orElse(null))
      .then(async (row) => {
        const revealAt = row ? Date.parse(row.reveal_at) : Number.NaN;
        const golden =
          revealAt <= now
            ? await getGoldenWeek({ revealAt, latestReveal: previous, pickIds: [id], viewerId: user.id })
            : null;
        return { row, golden };
      }),
    // Without its comments, the post still shows.
    listComments(supabase, id).catch(orElse([])),
    getSharedGroupsByPerson(),
    // How many on Radia picked the same song (nothing until it's revealed).
    getSongCounts([id]),
    // How many have played its preview (nothing until it's revealed).
    getListenCounts([id]),
  ]);
  if (!row) notFound();
  // The names of everyone who liked it or commented, and the likes on comments.
  const [people, commentLikes] = await Promise.all([
    loadPeople(supabase, [...row.likes, ...comments].map(({ user_id }) => user_id)),
    loadCommentLikes(supabase, "comment_like_counts", comments.map((comment) => comment.id)),
  ]);

  const revealAt = Date.parse(row.reveal_at);
  const revealed = revealAt <= now;
  const viewer = { id: user.id, name: user.displayName, photo: user.photo };
  const post = toPost(row, viewer, people);

  return (
    <>
      <BackLink fallback="/feed" fallbackLabel="Feed" />
      <h1 className="mt-2 text-2xl font-semibold tracking-[-0.3px] break-words">{post.authorName}’s pick</h1>
      <p className="mt-1 mb-4 text-sm text-balance text-text-muted">
        {revealed
          ? `Revealed ${describeRevealTime(revealAt)}`
          : `Only you can see this until it’s revealed: ${describeRevealTime(revealAt)}`}
      </p>
      <PostComments
        pickId={row.id}
        author={post.authorName}
        comments={comments.map((comment) => toComment(comment, people, commentLikes))}
        you={viewer}
        isYourPick={post.isYou}
        canComment={revealed}
        now={now}
        inline
      >
        <GoldenRecordChoice current={golden?.current ?? null}>
          <PostCard
            first
            post={{
              ...post,
              groups: sharedGroups.get(row.user_id),
              // "this week" on the latest revealed week, "that week" on an older one.
              songCounts: withLatestWeek(songCounts.get(row.id), revealAt === previous),
              listeners: listenCounts.get(row.id),
              // Likes open once it's revealed.
              likes: revealed ? post.likes : undefined,
              golden: golden?.posts.get(row.id),
            }}
          />
        </GoldenRecordChoice>
        <CommentsSection />
      </PostComments>
    </>
  );
}
