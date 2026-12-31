import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CAPS_LABEL, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/buttons";
import { Card } from "@/components/card";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { Countdown, CountdownFace } from "@/features/stereo/countdown";
import { Decorated } from "@/features/festive/decorated";
import { FeedbackPrompt } from "@/features/feedback/prompt";
import { FestiveBackdrop } from "@/features/festive/backdrop";
import { FirstFriends } from "@/features/first-friends/card";
import { FirstRunSetup } from "@/features/first-run/setup";
import { FriendsLockedIn } from "@/features/lock-ins/friends-line";
import { HomeHeader } from "@/features/navigation/home-header";
import { PreviewButton } from "@/features/pick/preview-button";
import { previewSourcesForPick } from "@/lib/music/schema";
import { RevealBanner } from "@/features/reveal/banner";
import { Stereo } from "@/features/stereo/stereo";
import { getCurrentUser } from "@/features/auth/current-user";
import { getMyUpcomingPick } from "@/features/pick/my-pick";
import { describeRevealTime, getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";
import { REVEAL_SCHEDULE } from "@/config";

const STEREO_LABEL = "Choose your song for the next reveal";

// Home: its own header (the Midweek Mix CD, "Radia" and your avatar), then
// the stereo counting down to the next reveal, "The picks are in!"
// after a reveal, and your pick for the next one. Also where the first-run
// setup appears (Home Screen and notifications), since Radia opens here and
// sign-up lands here. Someone new, with no connections yet, gets "Add your
// first friends" under the stereo; someone with friends gets a line such as
// "3 of your friends have locked in their song of the week!". Pull down to
// refresh it. Behind it all, the "dusk sky", with a soft lilac glow behind
// the stereo.
export default function HomePage() {
  return (
    <div className="flex flex-col gap-4">
      <HomeHeader />
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 bg-sky" />
      {/* Snow at Christmas, fireworks at New Year, behind everything. */}
      <FestiveBackdrop />
      <PullToRefresh />
      <Suspense fallback={null}>
        <Setup />
      </Suspense>
      <div className="relative">
        {/* Out to the page's side padding (16px) and no further, so on a phone it's
            exactly as wide as the screen. Any wider made Home wider than the
            screen, so it could slide sideways. It fades out before its sides. */}
        <div aria-hidden="true" className="pointer-events-none absolute -inset-x-4 -inset-y-4 bg-stereo-glow" />
        <Suspense
          fallback={
            <Stereo label={STEREO_LABEL}>
              <CountdownFace />
            </Stereo>
          }
        >
          <LiveStereo />
        </Suspense>
      </div>
      <Suspense fallback={null}>
        <LatestReveal />
      </Suspense>
      {/* Tucked under the stereo, whose box ends in its own soft shadow. */}
      <div className="-mt-2 flex flex-col items-center gap-2 text-center">
        <h1 className="text-[22px] font-semibold text-balance">What’s your song of the week?</h1>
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
            <p className="text-text-muted">Loading your pick…</p>
          </Card>
        }
      >
        <YourPick />
        {/* "Leave feedback", until you've sent some. */}
        <FeedbackPrompt />
      </Suspense>
    </div>
  );
}

// The first-run setup, then a new account's walkthrough and first song.
async function Setup() {
  const user = await getCurrentUser();
  return user && <FirstRunSetup accountId={user.id} />;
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
      <p className="text-balance text-text-muted">
        Next reveal:{" "}
        <time dateTime={new Date(next).toISOString()} className="font-medium text-text">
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
        <p className="text-rose-tint-text">We couldn’t load your pick. Please refresh the page.</p>
      </Card>
    );
  }

  if (!pick) {
    return (
      <Decorated variant={1}>
        <Card>
          <p className={CAPS_LABEL}>{LABEL}</p>
          <p className="mt-2 text-[17px] font-semibold">No song picked yet</p>
          <p className="mt-1 text-sm text-text-muted">
            Choose one before the reveal. You can change it as often as you like until then.
          </p>
          <Link href="/pick" className={`mt-4 ${PRIMARY_BUTTON}`}>
            Pick a song
          </Link>
        </Card>
      </Decorated>
    );
  }

  const previewSources = previewSourcesForPick(pick);
  return (
    <div className="flex flex-col gap-3">
      <Decorated variant={1}>
        <Card>
          <div className="flex items-center gap-3.5">
            {pick.album_art_url ? (
              <Image
                src={pick.album_art_url}
                alt=""
                width={64}
                height={64}
                className="size-16 shrink-0 rounded-[10px] bg-surface-raised"
              />
            ) : (
              <div className="size-16 shrink-0 rounded-[10px] bg-surface-raised" />
            )}
            <div className="min-w-0 flex-1">
              <p className={CAPS_LABEL}>{LABEL}</p>
              <p className="mt-1 truncate text-base font-semibold">{pick.track_name}</p>
              <p className="truncate text-sm text-text-muted">{pick.artist_name}</p>
            </div>
            {previewSources.length > 0 && (
              <PreviewButton
                sources={previewSources}
                song={`${pick.track_name} by ${pick.artist_name}`}
                size="sm"
              />
            )}
          </div>
          {pick.caption && <p className="mt-3 text-sm text-text-2">“{pick.caption}”</p>}
        </Card>
      </Decorated>
      <Link href="/pick" className={SECONDARY_BUTTON}>
        Change song
      </Link>
    </div>
  );
}

// "YOUR PICK · LOCKS SUNDAY": picks lock at the reveal.
const LABEL = `Your pick · locks ${REVEAL_SCHEDULE.day}`;
