import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CAPS_LABEL, PRIMARY_BUTTON } from "@/components/buttons";
import { Card } from "@/components/card";
import { FeedbackAskGate } from "@/features/feedback/ask-gate";
import { loadFeedbackAsk } from "@/features/feedback/load-ask";
import { SharedFeedbackSurvey } from "@/features/feedback/shared-survey";
import { FeedbackPrompt } from "@/features/feedback/prompt";
import { FestiveBackdrop } from "@/features/festive/backdrop";
import { FirstFriends } from "@/features/first-friends/card";
import { GoldenRecordChoice } from "@/features/golden-record/choice";
import { GoldenIntroGate } from "@/features/golden-record/intro-gate";
import { getGoldenWeek } from "@/features/golden-record/load";
import { isFirstGoldenWeek, shouldShowGoldenIntro } from "@/features/golden-record/rules";
import { FeedMixBar } from "@/features/mix/feed-bar";
import { PostCard, type Post } from "@/features/posts/card";
import { toPost } from "@/features/posts/to-post";
import { loadCommentLikes } from "@/features/reactions/load-comment-likes";
import { loadPeople } from "@/features/reactions/load-people";
import { toComment } from "@/features/reactions/rows";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { RefreshAt } from "@/features/reveal/refresh-at";
import { NothingToReveal, RevealSequence } from "@/features/reveal/sequence";
import { FeedPlaceKeeper } from "@/features/navigation/feed-place-keeper";
import { FeedSuggestions } from "@/features/suggestions/section";
import { FeedNotificationsPill } from "@/features/first-run/feed-pill-slot";
import { notificationsPillPlaces } from "@/features/first-run/feed-pill-places";
import { loadPreferencesIfKnown } from "@/features/first-run/actions";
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
import { countRevealedPicks, listFeedPosts, orElse } from "@/lib/db";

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
  const [rows, sharedGroups] = await Promise.all([
    listFeedPosts(supabase, new Date(previous)).catch(orElse(null)),
    getSharedGroupsByPerson(),
  ]);

  if (!rows) {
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
  // that can't be loaded count as no answer, but never show the golden
  // record's introduction, as it may have been seen).
  // "Leave feedback" is loaded here too, so it arrives with the posts and
  // never pushes them down.
  // And the week's golden records (none before the first week), and the names of
  // everyone who liked or commented, and the likes on comments.
  // And whether to ask for feedback, which depends on the preferences.
  const loadingPreferences = loadPreferencesIfKnown();
  const [streaks, songCounts, listenCounts, preferences, feedbackPrompt, golden, people, commentLikes, feedbackAsk] = await Promise.all([
    getStreaks(rows.map((row) => row.user_id)),
    getSongCounts(rows.map((row) => row.id)),
    getListenCounts(rows.map((row) => row.id)),
    loadingPreferences,
    FeedbackPrompt(),
    getGoldenWeek({ revealAt: previous, latestReveal: previous, pickIds: rows.map((row) => row.id), viewerId: user.id }),
    loadPeople(supabase, rows.flatMap((row) => [...row.likes, ...row.comments].map(({ user_id }) => user_id))),
    loadCommentLikes(supabase, "comment_like_counts", rows.flatMap((row) => row.comments.map(({ id }) => id))),
    loadingPreferences.then((known) => loadFeedbackAsk(user.id, previous, known)),
  ]);
  const viewer = { id: user.id, name: user.displayName, photo: user.photo };
  const posts: Post[] = rows.map((row) => ({
    ...toPost(row, viewer, people),
    streak: streaks.get(row.user_id),
    groups: sharedGroups.get(row.user_id),
    songCounts: withLatestWeek(songCounts.get(row.id), true),
    listeners: listenCounts.get(row.id),
    comments: { list: row.comments.map((comment) => toComment(comment, people, commentLikes)), now },
    golden: golden?.posts.get(row.id),
  }));

  if (posts.length === 0) {
    // Have any of your people's picks ever been revealed? If not, the first
    // reveal is still to come (for you).
    const revealed = await countRevealedPicks(supabase, new Date(now)).catch(orElse(0));
    return (
      <>
        <RefreshAt time={next} />
        <NothingToReveal />
        <EmptyFeed firstReveal={revealed === 0} nextReveal={describeRevealTime(next)} />
      </>
    );
  }

  // The notifications pill after every 5th post (or after the last, on a
  // shorter Feed), by post index. Each decides for itself whether to show,
  // as only the browser knows if this device has notifications on.
  const reveal = await play;
  const pills: Record<number, ReactNode> = {};
  for (const place of notificationsPillPlaces(posts.length)) {
    pills[place - 1] = <FeedNotificationsPill reveal={reveal} userId={user.id} answer={preferences?.notificationsAnswer} />;
  }

  const othersPosts = posts.filter((post) => !post.isYou).length;
  const ask = othersPosts > 0 ? feedbackAsk : null;

  return (
    <SharedFeedbackSurvey>
      <RefreshAt time={next} />
      <header className="mb-4 grid grid-cols-[1fr_auto] gap-x-3">
        <p className={`col-span-2 ${CAPS_LABEL}`}>
          <time dateTime={new Date(previous).toISOString()}>
            Revealed {describeShortTime(previous, REVEAL_SCHEDULE.timeZone)}
          </time>
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-[-0.3px]">This week’s picks</h1>
        <p className="col-start-1 mt-0.5 text-sm text-text-muted">{posts.length === 1 ? "1 pick" : `${posts.length} picks`}</p>
        {/* On the title's line, at the right, and smaller than on Home. The
            pill looks 32px tall, but can be tapped 6px above and below it too. */}
        {feedbackPrompt && (
          <div className="col-start-2 row-start-2 mt-1 self-center [&>button]:relative [&>button]:min-h-8 [&>button]:px-3 [&>button]:text-xs [&>button]:after:absolute [&>button]:after:-inset-y-[7px] [&>button]:after:inset-x-0">
            {feedbackPrompt}
          </div>
        )}
      </header>
      <FeedPlaceKeeper revealAt={previous} fromRevealLink={reveal} />
      {/* A fresh start when switching between /feed and /feed?reveal=1
          (Radia keeps one Feed page for both). */}
      <GoldenRecordChoice current={golden?.current ?? null}>
        {/* "Meet the golden record", then the ask for feedback. The reveal
            waits for both, and both wait for someone else's song. */}
        <GoldenIntroGate
          show={preferences !== null && shouldShowGoldenIntro({ preferences, latestReveal: previous, othersPosts })}
          firstWeek={isFirstGoldenWeek(previous)}
          next={ask ? "Next" : undefined}
          userId={user.id}
        >
          <FeedbackAskGate ask={ask} hasSent={feedbackPrompt === null} userId={user.id}>
            <RevealSequence key={String(reveal)} revealAt={previous} play={reveal} after={pills}>
              {posts.map((post, index) => (
                <PostCard key={post.id} post={post} first={index === 0} lights={index % 2 === 0} />
              ))}
            </RevealSequence>
          </FeedbackAskGate>
        </GoldenIntroGate>
      </GoldenRecordChoice>
      <p className="mt-8 text-center text-sm text-balance text-text-muted">
        You’re all caught up. Next reveal: {describeRevealTime(next)}.{" "}
        <Link href="/pick" className="font-semibold text-lilac hover:underline">
          Pick your song
        </Link>
      </p>
    </SharedFeedbackSurvey>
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
