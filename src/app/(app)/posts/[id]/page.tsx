import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PostCard } from "@/components/post-card";
import { getCurrentUser } from "@/lib/auth";
import { isUuid } from "@/lib/ids";
import { describeRevealTime, getRevealTimes } from "@/lib/reveal";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Post" };

// One pick on its own page (opened from a profile). The database only lets
// people see someone else's pick once it has been revealed.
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
  const { data: row } = await supabase
    .from("picks")
    .select(
      "id, user_id, reveal_at, track_name, artist_name, album_name, album_art_url, spotify_url, caption, author:profiles(display_name)",
    )
    .eq("id", id)
    .maybeSingle();
  if (!row) notFound();

  const authorName = row.author?.display_name ?? "Someone";
  const revealAt = Date.parse(row.reveal_at);
  const revealed = revealAt <= now;

  return (
    <>
      <Link
        href={`/people/${row.user_id}`}
        className="text-sm font-semibold text-lilac hover:underline"
      >
        ← {row.user_id === user.id ? "Your profile" : `${authorName}’s profile`}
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
          isYou: row.user_id === user.id,
          trackName: row.track_name,
          artistName: row.artist_name,
          albumName: row.album_name,
          albumArtUrl: row.album_art_url,
          spotifyUrl: row.spotify_url,
          caption: row.caption,
        }}
      />
    </>
  );
}
