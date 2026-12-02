import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card } from "@/components/card";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { Countdown, CountdownFace } from "@/features/stereo/countdown";
import { FirstFriends } from "@/features/first-friends/card";
import { FirstRunSetup } from "@/features/first-run/setup";
import { FriendsLockedIn } from "@/features/lock-ins/friends-line";
import { PreviewButton } from "@/features/pick/preview-button";
import { previewSourcesForPick } from "@/lib/music/schema";
import { RevealBanner } from "@/features/reveal/banner";
import { Stereo } from "@/features/stereo/stereo";
import { getCurrentUser } from "@/features/auth/current-user";
import { getMyUpcomingPick } from "@/features/pick/my-pick";
import { describeRevealTime, getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";

const STEREO_LABEL = "Choose your song for the next reveal";

// Home: the stereo counting down to the next reveal, "The picks are in!"
// after a reveal, and your pick for the next one. Also where the first-run
// setup appears (Home Screen and notifications), since Radia opens here and
// sign-up lands here. Someone new, with no connections yet, gets "Add your
// first friends" under the stereo; someone with friends gets a line such as
// "3 of your friends have locked in their song of the week!". Pull down to
// refresh it.
export default function HomePage() {
  return (
    <div className="flex flex-col gap-5">
      <PullToRefresh />
      <FirstRunSetup />
      <Suspense
        fallback={
          <Stereo label={STEREO_LABEL}>
            <CountdownFace />
          </Stereo>
        }
      >
        <LiveStereo />
      </Suspense>
      <Suspense fallback={null}>
        <LatestReveal />
      </Suspense>
      <div className="flex flex-col items-center gap-3 text-center">
        <div>
          <h1 className="text-xl font-semibold text-balance">What’s your song of the week?</h1>
          <p className="mt-1 text-sm font-light text-mist italic">pick a songgg, any songgg</p>
        </div>
        <Suspense fallback={<p className="h-5" />}>
          <NextReveal />
        </Suspense>
        {/* "3 of your friends have locked in their song of the week!" */}
        <Suspense fallback={null}>
          <FriendsLockedIn />
        </Suspense>
      </div>
      {/* For someone new, with no connections yet: "Add your first friends". */}
      <Suspense fallback={null}>
        <FirstFriends />
      </Suspense>
      <Suspense
        fallback={
          <Card>
            <p className="text-mist">Loading your pick…</p>
          </Card>
        }
      >
        <YourPick />
      </Suspense>
    </div>
  );
}

// The stereo with everything moving: the countdown, the needle travelling
// through the week, and the "on air" light once you've picked.
async function LiveStereo() {
  const [{ now, previous, next }, { pick }] = await Promise.all([getRevealTimes(), getMyUpcomingPick()]);
  return (
    <Stereo label={STEREO_LABEL} live={{ next, previous, serverNow: now, onAir: Boolean(pick) }}>
      <Countdown target={next} previous={previous} serverNow={now} />
    </Stereo>
  );
}

// "The picks are in!", if the latest reveal had songs you can see (the card
// itself works out whether this device has already watched it).
async function LatestReveal() {
  const user = await getCurrentUser();
  if (!user) return null;
  const { previous } = await getRevealTimes();
  const supabase = await createClient();
  const { count } = await supabase
    .from("picks")
    .select("id", { count: "exact", head: true })
    .eq("reveal_at", new Date(previous).toISOString());
  if (!count) return null;
  return <RevealBanner revealAt={previous} count={count} when={describeRevealTime(previous)} />;
}

async function NextReveal() {
  const { next, testEveryMinutes } = await getRevealTimes();
  return (
    <div className="flex flex-col items-center gap-2 text-center text-sm">
      <p className="text-balance text-mist">
        Next reveal:{" "}
        <time dateTime={new Date(next).toISOString()} className="font-semibold text-lilac-soft">
          {describeRevealTime(next)}
        </time>
      </p>
      {testEveryMinutes && (
        <p className="rounded-full bg-amber-300/15 px-3 py-1 text-xs font-semibold text-amber-200">
          Test mode: a reveal every {testEveryMinutes} min
        </p>
      )}
    </div>
  );
}

async function YourPick() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { pick, failed } = await getMyUpcomingPick();

  if (failed) {
    return (
      <Card>
        <p className="text-rose-300">We couldn’t load your pick. Please refresh the page.</p>
      </Card>
    );
  }

  if (!pick) {
    return (
      <Card>
        <p className="text-lg font-semibold">No song picked yet</p>
        <p className="mt-1 text-sm text-mist">
          Choose one before the reveal. You can change it as often as you like until then.
        </p>
        <Link
          href="/pick"
          className="mt-5 block rounded-full bg-lilac py-3 text-center font-semibold text-night transition hover:bg-lilac-soft"
        >
          Pick a song
        </Link>
      </Card>
    );
  }

  const previewSources = previewSourcesForPick(pick);
  return (
    <Card>
      <p className="text-xs font-semibold tracking-wider text-mist uppercase">Your pick</p>
      <div className="mt-3 flex items-center gap-4">
        {pick.album_art_url ? (
          <Image
            src={pick.album_art_url}
            alt=""
            width={64}
            height={64}
            className="size-16 shrink-0 rounded-xl bg-grape"
          />
        ) : (
          <div className="size-16 shrink-0 rounded-xl bg-grape" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{pick.track_name}</p>
          <p className="truncate text-sm text-mist">{pick.artist_name}</p>
        </div>
        {previewSources.length > 0 && (
          <PreviewButton
            sources={previewSources}
            song={`${pick.track_name} by ${pick.artist_name}`}
            size="sm"
          />
        )}
      </div>
      {pick.caption && <p className="mt-3 text-sm text-lilac-soft">“{pick.caption}”</p>}
      <Link
        href="/pick"
        className="mt-5 block rounded-full border border-lilac/40 py-2.5 text-center font-semibold text-lilac transition hover:bg-lilac/10"
      >
        Change song
      </Link>
    </Card>
  );
}
