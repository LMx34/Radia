import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card } from "@/components/card";
import { PostCard, type Post } from "@/components/post-card";
import { RefreshAt } from "@/components/refresh-at";
import { RevealSequence } from "@/components/reveal-sequence";
import { getCurrentUser } from "@/lib/auth";
import { describeRevealTime, getRevealTimes } from "@/lib/reveal";
import { getSharedGroupsByPerson } from "@/lib/shared-groups";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Feed" };

// The Feed: the latest reveal's picks from everyone you're friends with or
// share a group with, each person once, tagged with the groups you share.
// They stay here until the next reveal replaces them. (The database itself
// hides picks that aren't revealed yet, and everyone else's.) Opened from
// "See the reveal" (/feed?reveal=1), the posts unveil one at a time.
export default function FeedPage({ searchParams }: PageProps<"/feed">) {
  return (
    <Suspense fallback={<FeedSkeleton />}>
      <Feed play={searchParams.then(({ reveal }) => reveal === "1")} />
    </Suspense>
  );
}

async function Feed({ play }: { play: Promise<boolean> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { now, previous, next } = await getRevealTimes();
  const supabase = await createClient();
  const [{ data, error }, sharedGroups] = await Promise.all([
    supabase
      .from("picks")
      .select(
        "id, user_id, track_name, artist_name, album_name, album_art_url, spotify_url, preview_url, caption, author:profiles(display_name, avatar_url), comments(count)",
      )
      .eq("reveal_at", new Date(previous).toISOString())
      .order("created_at", { ascending: true }), // in the order people first picked
    getSharedGroupsByPerson(),
  ]);

  if (error) {
    console.error("Loading the Feed failed:", error.code, error.message);
    return (
      <Card>
        <p className="text-rose-300">We couldn’t load the Feed. Please refresh the page.</p>
      </Card>
    );
  }

  const posts: Post[] = (data ?? []).map((row) => ({
    id: row.id,
    authorId: row.user_id,
    authorName: row.author?.display_name ?? "Someone",
    authorPhoto: row.author?.avatar_url ?? null,
    isYou: row.user_id === user.id,
    groups: sharedGroups.get(row.user_id),
    trackName: row.track_name,
    artistName: row.artist_name,
    albumName: row.album_name,
    albumArtUrl: row.album_art_url,
    spotifyUrl: row.spotify_url,
    previewUrl: row.preview_url,
    caption: row.caption,
    commentCount: row.comments[0]?.count ?? 0,
  }));

  if (posts.length === 0) {
    // Have any of your people's picks ever been revealed? If not, the first
    // reveal is still to come (for you).
    const { count } = await supabase
      .from("picks")
      .select("id", { count: "exact", head: true })
      .lte("reveal_at", new Date(now).toISOString());
    return (
      <>
        <RefreshAt time={next} />
        <EmptyFeed firstReveal={!count} nextReveal={describeRevealTime(next)} />
      </>
    );
  }

  return (
    <>
      <RefreshAt time={next} />
      <header className="mb-5">
        <h1 className="text-2xl font-semibold">This week’s picks</h1>
        <p className="mt-1 text-sm text-balance text-mist">
          Revealed {describeRevealTime(previous)} ·{" "}
          {posts.length === 1 ? "1 pick" : `${posts.length} picks`}
        </p>
      </header>
      <RevealSequence revealAt={previous} play={await play}>
        {posts.map((post, index) => (
          <PostCard key={post.id} post={post} first={index === 0} />
        ))}
      </RevealSequence>
      <p className="mt-8 text-center text-sm text-balance text-mist">
        You’re all caught up. Next reveal: {describeRevealTime(next)}.{" "}
        <Link href="/pick" className="font-semibold text-lilac hover:underline">
          Pick your song
        </Link>
      </p>
    </>
  );
}

function EmptyFeed({ firstReveal, nextReveal }: { firstReveal: boolean; nextReveal: string }) {
  return (
    <>
      <h1 className="mb-5 text-2xl font-semibold">Feed</h1>
      <Card>
        <p className="text-lg font-semibold">
          {firstReveal ? "Nothing to see… yet" : "No picks this week"}
        </p>
        <p className="mt-2 text-mist">
          {firstReveal
            ? `Your friends’ and groups’ songs appear here together at the next reveal: ${nextReveal}.`
            : `None of your friends or groups picked a song for the last reveal. The next one is ${nextReveal}.`}
        </p>
        <Link
          href="/pick"
          className="mt-5 block rounded-full bg-lilac py-3 text-center font-semibold text-night transition hover:bg-lilac-soft"
        >
          Pick your song
        </Link>
      </Card>
    </>
  );
}

// Shown for a moment while the Feed loads.
function FeedSkeleton() {
  return (
    <div className="flex flex-col gap-6 motion-safe:animate-pulse">
      <p className="sr-only">Loading the Feed…</p>
      <div aria-hidden="true" className="h-8 w-48 rounded-full bg-grape/40" />
      {[0, 1].map((key) => (
        <div
          key={key}
          aria-hidden="true"
          className="overflow-hidden rounded-3xl border border-lilac/10 bg-plum/50"
        >
          <div className="flex items-center gap-3 px-4 py-3">
            <div className="size-8 rounded-full bg-grape/60" />
            <div className="h-4 w-28 rounded-full bg-grape/60" />
          </div>
          <div className="aspect-square bg-grape/40" />
          <div className="space-y-2 p-4">
            <div className="h-5 w-40 rounded-full bg-grape/60" />
            <div className="h-4 w-24 rounded-full bg-grape/40" />
          </div>
        </div>
      ))}
    </div>
  );
}
