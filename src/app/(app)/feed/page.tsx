import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CAPS_LABEL, PRIMARY_BUTTON } from "@/components/buttons";
import { Card } from "@/components/card";
import { FestiveBackdrop } from "@/features/festive/backdrop";
import { FirstFriends } from "@/features/first-friends/card";
import { FeedMixBar } from "@/features/mix/feed-bar";
import { PostCard, type Post } from "@/features/posts/card";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { RefreshAt } from "@/features/reveal/refresh-at";
import { NothingToReveal, RevealSequence } from "@/features/reveal/sequence";
import { FeedPlaceKeeper } from "@/features/navigation/feed-place-keeper";
import { FeedSuggestions } from "@/features/suggestions/section";
import { FeedNotificationsPill } from "@/features/first-run/feed-pill-slot";
import { notificationsPillPlaces } from "@/features/first-run/feed-pill-places";
import { loadPreferences } from "@/features/first-run/actions";
import { getCurrentUser } from "@/features/auth/current-user";
import { describeRevealTime, getRevealTimes } from "@/features/reveal/times";
import { describeShortTime } from "@/features/reveal/weekly-time";
import { REVEAL_SCHEDULE } from "@/config";
import { getSharedGroupsByPerson } from "@/features/people/shared-groups";
import { getStreaks } from "@/features/streaks/streaks";
import { getSongCounts } from "@/features/posts/load-song-counts";
import { getListenCounts } from "@/features/posts/load-listen-counts";
import { withLatestWeek } from "@/features/posts/song-counts";
import { createClient } from "@/lib/supabase/server";
import { isExplicitPick, previewSourcesForPick } from "@/lib/music/schema";
import { gifFromColumns } from "@/lib/gifs";

export const metadata: Metadata = { title: "Feed" };

// The Feed: the latest reveal's picks from everyone you're friends with or
// share a group with, each person once, tagged with the groups you share.
// They stay here until the next reveal replaces them. (The database itself
// hides picks that aren't revealed yet, and everyone else's.) Opened from
// "See the reveal" (/feed?reveal=1), the posts unveil one at a time.
//
// Above them all, the Midweek Mix's story bar, which scrolls away with the
// Feed. It arrives together with the posts, so neither pushes the other
// down, and steps aside while the reveal plays.
//
// At the bottom, "People you might know", loaded on its own after the posts
// (it waits for the reveal to finish playing too).
export default function FeedPage({ searchParams }: PageProps<"/feed">) {
  const play = searchParams.then(({ reveal }) => reveal === "1");
  return (
    <>
      <PullToRefresh />
      {/* Snow at Christmas, fireworks at New Year, behind everything. */}
      <FestiveBackdrop />
      <Suspense fallback={<FeedSkeleton />}>
        <FeedMixBar reveal={play} />
        {/* For someone new, with no connections yet: "Add your first friends". */}
        <Suspense fallback={null}>
          <FirstFriends className="mb-6" />
        </Suspense>
        <Feed play={play} />
        <Suspense fallback={null}>
          <FeedSuggestions reveal={play} className="mt-10" />
        </Suspense>
      </Suspense>
    </>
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
        "id, user_id, track_name, artist_name, album_name, album_art_url, album_colour, spotify_url, preview_url, music, caption, author:profiles!picks_user_id_fkey(display_name, avatar_url), comments(id, user_id, parent_id, body, gif_id, gif_title, gif_width, gif_height, created_at, author:profiles(display_name, avatar_url)), likes(user_id, created_at, liker:profiles(display_name, avatar_url))",
      )
      .eq("reveal_at", new Date(previous).toISOString())
      .order("created_at", { ascending: true }) // in the order people first picked
      // Each post's comments, oldest first (the database only shows the ones
      // from people you're connected to). There are only a week's worth.
      .order("created_at", { referencedTable: "comments", ascending: true })
      // Every like you're allowed to see, newest first.
      .order("created_at", { referencedTable: "likes", ascending: false }),
    getSharedGroupsByPerson(),
  ]);

  if (error) {
    console.error("Loading the Feed failed:", error.code, error.message);
    // Nothing will be revealed here, so the story bar needn't wait for it.
    return (
      <>
        <NothingToReveal />
        <Card>
          <p className="text-rose-tint-text">We couldn’t load the Feed. Please refresh the page.</p>
        </Card>
      </>
    );
  }

  // Everyone's streak (weeks in a row they've picked), for the flames, and
  // how many on Radia picked each song, for the line under the artist, and
  // how many have played each post's preview, for the "4 listens" pill.
  // And the account's answer about notifications, for the pills (preferences
  // that can't be loaded come back as {}, which counts as no answer).
  const [streaks, songCounts, listenCounts, preferences] = await Promise.all([
    getStreaks((data ?? []).map((row) => row.user_id)),
    getSongCounts((data ?? []).map((row) => row.id)),
    getListenCounts((data ?? []).map((row) => row.id)),
    loadPreferences(),
  ]);
  const posts: Post[] = (data ?? []).map((row) => ({
    id: row.id,
    authorId: row.user_id,
    authorName: row.author?.display_name ?? "Someone",
    authorPhoto: row.author?.avatar_url ?? null,
    isYou: row.user_id === user.id,
    streak: streaks.get(row.user_id),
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
    songCounts: withLatestWeek(songCounts.get(row.id), true),
    listeners: listenCounts.get(row.id),
    viewer: { id: user.id, name: user.displayName, photo: user.photo },
    likes: {
      likers: row.likes.map((like) => ({
        id: like.user_id,
        name: like.liker?.display_name ?? null,
        photo: like.liker?.avatar_url ?? null,
      })),
    },
    comments: {
      list: row.comments.map((comment) => ({
        id: comment.id,
        authorId: comment.user_id,
        name: comment.author?.display_name ?? null,
        photo: comment.author?.avatar_url ?? null,
        body: comment.body,
        postedAt: Date.parse(comment.created_at),
        parentId: comment.parent_id,
        gif: gifFromColumns(comment),
      })),
      now,
    },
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
        <NothingToReveal />
        <EmptyFeed firstReveal={!count} nextReveal={describeRevealTime(next)} />
      </>
    );
  }

  // The notifications pill after every 5th post (or after the last, on a
  // shorter Feed), by post index. Each decides for itself whether to show,
  // as only the browser knows if this device has notifications on.
  const reveal = await play;
  const pills: Record<number, ReactNode> = {};
  for (const place of notificationsPillPlaces(posts.length)) {
    pills[place - 1] = <FeedNotificationsPill reveal={reveal} userId={user.id} answer={preferences.notificationsAnswer} />;
  }

  return (
    <>
      <RefreshAt time={next} />
      <header className="mb-4">
        <p className={CAPS_LABEL}>
          <time dateTime={new Date(previous).toISOString()}>
            Revealed {describeShortTime(previous, REVEAL_SCHEDULE.timeZone)}
          </time>
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-[-0.3px]">This week’s picks</h1>
        <p className="mt-0.5 text-sm text-text-muted">{posts.length === 1 ? "1 pick" : `${posts.length} picks`}</p>
      </header>
      <FeedPlaceKeeper revealAt={previous} fromRevealLink={reveal} />
      {/* A fresh start when switching between /feed and /feed?reveal=1
          (Radia keeps one Feed page for both). */}
      <RevealSequence key={String(reveal)} revealAt={previous} play={reveal} after={pills}>
        {posts.map((post, index) => (
          <PostCard key={post.id} post={post} first={index === 0} lights={index % 2 === 0} />
        ))}
      </RevealSequence>
      <p className="mt-8 text-center text-sm text-balance text-text-muted">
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
      <h1 className="mb-5 text-2xl font-semibold tracking-[-0.3px]">Feed</h1>
      <Card>
        <p className="text-[17px] font-semibold">
          {firstReveal ? "Nothing to see… yet" : "No picks this week"}
        </p>
        <p className="mt-2 text-text-muted">
          {firstReveal
            ? `Your friends’ and groups’ songs appear here together at the next reveal: ${nextReveal}.`
            : `None of your friends or groups picked a song for the last reveal. The next one is ${nextReveal}.`}
        </p>
        <Link href="/pick" className={`mt-5 ${PRIMARY_BUTTON}`}>
          Pick your song
        </Link>
      </Card>
    </>
  );
}

// Shown for a moment while the Feed loads, in the shape of the posts.
function FeedSkeleton() {
  return (
    <div className="flex flex-col gap-5 motion-safe:animate-pulse">
      <p className="sr-only">Loading the Feed…</p>
      <div aria-hidden="true" className="h-8 w-48 rounded-full bg-surface" />
      {[0, 1].map((key) => (
        <div
          key={key}
          aria-hidden="true"
          className="overflow-hidden border-b border-divider pb-4"
        >
          <div className="flex items-center gap-2.5 px-3.5 pt-3 pb-2.5">
            <div className="size-8 rounded-full bg-surface-raised" />
            <div className="h-4 w-28 rounded-full bg-surface-raised" />
          </div>
          <div className="mx-auto aspect-square w-[68%] rounded-2xl bg-surface" />
          <div className="mx-auto mt-3 h-5 w-40 rounded-full bg-surface-raised" />
          <div className="mx-auto mt-2 h-4 w-24 rounded-full bg-surface" />
          <div className="mx-3.5 mt-4 h-4 w-3/4 rounded-full bg-surface" />
        </div>
      ))}
    </div>
  );
}
