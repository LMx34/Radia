import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { CommentForm, DeleteCommentButton } from "@/components/comment-controls";
import { PostCard } from "@/components/post-card";
import { REVEAL_SCHEDULE } from "@/config";
import { getCurrentUser } from "@/lib/auth";
import { isUuid } from "@/lib/ids";
import { describeRevealTime, getRevealTimes } from "@/lib/reveal";
import { getSharedGroupsByPerson } from "@/lib/shared-groups";
import { createClient } from "@/lib/supabase/server";
import { describeAgo } from "@/lib/weekly-time";

export const metadata: Metadata = { title: "Post" };

// One pick on its own page, with its comments. The database only lets
// people see someone else's pick (and its comments) once it's revealed.
export default function PostPage({ params }: PageProps<"/posts/[id]">) {
  return (
    <Suspense
      fallback={<div className="aspect-[3/4] rounded-3xl bg-plum/50 motion-safe:animate-pulse" />}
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

  const { now } = await getRevealTimes();
  const supabase = await createClient();
  const [{ data: row }, { data: comments, error: commentsError }, sharedGroups] = await Promise.all([
    supabase
      .from("picks")
      .select(
        "id, user_id, reveal_at, track_name, artist_name, album_name, album_art_url, spotify_url, preview_url, caption, author:profiles!picks_user_id_fkey(display_name, avatar_url), likes(user_id, created_at, liker:profiles(display_name, avatar_url))",
      )
      .eq("id", id)
      .order("created_at", { referencedTable: "likes", ascending: false })
      .maybeSingle(),
    supabase
      .from("comments")
      .select("id, user_id, body, created_at, author:profiles(display_name, avatar_url)")
      .eq("pick_id", id)
      .order("created_at", { ascending: true }),
    getSharedGroupsByPerson(),
  ]);
  if (!row) notFound();
  if (commentsError) console.error("Loading comments failed:", commentsError.code, commentsError.message);

  const authorName = row.author?.display_name ?? "Someone";
  const revealAt = Date.parse(row.reveal_at);
  const revealed = revealAt <= now;
  const isYourPick = row.user_id === user.id;
  const count = comments?.length ?? 0;

  return (
    <>
      <Link
        href={`/people/${row.user_id}`}
        className="text-sm font-semibold text-lilac hover:underline"
      >
        ← {isYourPick ? "Your profile" : `${authorName}’s profile`}
      </Link>
      <p className="mt-2 mb-4 text-sm text-balance text-mist">
        {revealed
          ? `Revealed ${describeRevealTime(revealAt)}`
          : `Only you can see this until it’s revealed: ${describeRevealTime(revealAt)}`}
      </p>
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
          artistName: row.artist_name,
          albumName: row.album_name,
          albumArtUrl: row.album_art_url,
          spotifyUrl: row.spotify_url,
          previewUrl: row.preview_url,
          caption: row.caption,
          // Likes open once it's revealed.
          likes: revealed
            ? {
                likers: row.likes.map((like) => ({
                  id: like.user_id,
                  name: like.liker?.display_name ?? null,
                  photo: like.liker?.avatar_url ?? null,
                })),
                you: { id: user.id, name: user.displayName, photo: user.photo },
              }
            : undefined,
        }}
      />

      <section id="comments" className="mt-6 scroll-mt-4">
        <h2 className="text-sm font-semibold tracking-wider text-mist uppercase">
          Comments{count > 0 ? ` (${count})` : ""}
        </h2>
        {!revealed ? (
          <p className="mt-3 text-sm text-mist">Comments open once it’s revealed.</p>
        ) : (
          <>
            {count === 0 ? (
              <p className="mt-3 text-sm text-mist">No comments yet. Start the conversation!</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-4">
                {comments?.map((comment) => {
                  const name = comment.author?.display_name ?? "Someone";
                  const postedAt = Date.parse(comment.created_at);
                  return (
                    <li key={comment.id} className="flex gap-3">
                      <Link
                        href={`/people/${comment.user_id}`}
                        tabIndex={-1}
                        aria-hidden="true"
                        className="shrink-0"
                      >
                        <Avatar name={name} photo={comment.author?.avatar_url} size="sm" />
                      </Link>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">
                          <Link
                            href={`/people/${comment.user_id}`}
                            className="font-semibold hover:text-lilac-soft"
                          >
                            {name}
                          </Link>
                          <span className="text-mist">
                            {" · "}
                            <time
                              dateTime={new Date(postedAt).toISOString()}
                              title={describeRevealTime(postedAt)}
                            >
                              {describeAgo(postedAt, now, REVEAL_SCHEDULE.timeZone)}
                            </time>
                          </span>
                        </p>
                        <p className="mt-0.5 break-words whitespace-pre-line text-lilac-soft">
                          {comment.body}
                        </p>
                      </div>
                      {(comment.user_id === user.id || isYourPick) && (
                        <DeleteCommentButton commentId={comment.id} />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <CommentForm pickId={row.id} />
          </>
        )}
      </section>
    </>
  );
}
