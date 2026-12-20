import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { BackLink } from "@/features/navigation/back-link";
import { PostCard } from "@/features/posts/card";
import { CommentsSection, PostComments } from "@/features/posts/comments";
import { getCurrentUser } from "@/features/auth/current-user";
import { isUuid } from "@/lib/ids";
import { describeRevealTime, getRevealTimes } from "@/features/reveal/times";
import { getSharedGroupsByPerson } from "@/features/people/shared-groups";
import { getSongCounts } from "@/features/posts/load-song-counts";
import { getListenCounts } from "@/features/posts/load-listen-counts";
import { withLatestWeek } from "@/features/posts/song-counts";
import { createClient } from "@/lib/supabase/server";
import { isExplicitPick, previewSourcesForPick } from "@/lib/music/schema";
import { gifFromColumns } from "@/lib/gifs";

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
  const [{ data: row }, { data: comments, error: commentsError }, sharedGroups, songCounts, listenCounts] = await Promise.all([
    supabase
      .from("picks")
      .select(
        "id, user_id, reveal_at, track_name, artist_name, album_name, album_art_url, album_colour, spotify_url, preview_url, music, caption, author:profiles!picks_user_id_fkey(display_name, avatar_url), likes(user_id, created_at, liker:profiles(display_name, avatar_url))",
      )
      .eq("id", id)
      .order("created_at", { referencedTable: "likes", ascending: false })
      .maybeSingle(),
    supabase
      .from("comments")
      .select("id, user_id, parent_id, body, gif_id, gif_title, gif_width, gif_height, created_at, author:profiles(display_name, avatar_url)")
      .eq("pick_id", id)
      .order("created_at", { ascending: true }),
    getSharedGroupsByPerson(),
    // How many on Radia picked the same song (nothing until it's revealed).
    getSongCounts([id]),
    // How many have played its preview (nothing until it's revealed).
    getListenCounts([id]),
  ]);
  if (!row) notFound();
  if (commentsError) console.error("Loading comments failed:", commentsError.code, commentsError.message);

  const authorName = row.author?.display_name ?? "Someone";
  const revealAt = Date.parse(row.reveal_at);
  const revealed = revealAt <= now;
  const isYourPick = row.user_id === user.id;
  const viewer = { id: user.id, name: user.displayName, photo: user.photo };

  return (
    <>
      <BackLink fallback="/feed" fallbackLabel="Feed" />
      <h1 className="mt-2 text-2xl font-semibold tracking-[-0.3px] break-words">{authorName}’s pick</h1>
      <p className="mt-1 mb-4 text-sm text-balance text-text-muted">
        {revealed
          ? `Revealed ${describeRevealTime(revealAt)}`
          : `Only you can see this until it’s revealed: ${describeRevealTime(revealAt)}`}
      </p>
      <PostComments
        pickId={row.id}
        author={authorName}
        comments={(comments ?? []).map((comment) => ({
          id: comment.id,
          authorId: comment.user_id,
          name: comment.author?.display_name ?? null,
          photo: comment.author?.avatar_url ?? null,
          body: comment.body,
          postedAt: Date.parse(comment.created_at),
          parentId: comment.parent_id,
          gif: gifFromColumns(comment),
        }))}
        you={viewer}
        isYourPick={isYourPick}
        canComment={revealed}
        now={now}
        inline
      >
        <PostCard
          first
          post={{
            id: row.id,
            authorId: row.user_id,
            authorName,
            authorPhoto: row.author?.avatar_url ?? null,
            isYou: isYourPick,
            groups: sharedGroups.get(row.user_id),
            trackName: row.track_name,
            explicit: isExplicitPick(row),
            artistName: row.artist_name,
            albumName: row.album_name,
            albumArtUrl: row.album_art_url,
            albumColour: row.album_colour,
            spotifyUrl: row.spotify_url,
            previewSources: previewSourcesForPick(row),
            caption: row.caption,
            // "this week" on the latest revealed week, "that week" on an older one.
            songCounts: withLatestWeek(songCounts.get(row.id), revealAt === previous),
            listeners: listenCounts.get(row.id),
            viewer,
            // Likes open once it's revealed.
            likes: revealed
              ? {
                  likers: row.likes.map((like) => ({
                    id: like.user_id,
                    name: like.liker?.display_name ?? null,
                    photo: like.liker?.avatar_url ?? null,
                  })),
                }
              : undefined,
          }}
        />
        <CommentsSection />
      </PostComments>
    </>
  );
}
