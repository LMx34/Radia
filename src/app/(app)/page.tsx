import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card } from "@/components/card";
import { Countdown, CountdownFace } from "@/components/countdown";
import { PreviewButton } from "@/components/preview-button";
import { Stereo } from "@/components/stereo";
import { getCurrentUser } from "@/lib/auth";
import { describeRevealTime, getRevealTimes } from "@/lib/reveal";
import { createClient } from "@/lib/supabase/server";

// Home: the stereo counting down to the next reveal, and your pick for it.
export default function HomePage() {
  return (
    <div className="flex flex-col gap-5">
      <Stereo label="Choose your song for the next reveal">
        <Suspense fallback={<CountdownFace />}>
          <LiveCountdown />
        </Suspense>
      </Stereo>
      <div className="flex flex-col items-center gap-3 text-center">
        <div>
          <h1 className="text-xl font-semibold text-balance">What’s your song of the week?</h1>
          <p className="mt-1 text-sm font-light text-mist italic">pick a songgg, any songgg</p>
        </div>
        <Suspense fallback={<p className="h-5" />}>
          <NextReveal />
        </Suspense>
      </div>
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

async function LiveCountdown() {
  const { now, next } = await getRevealTimes();
  return <Countdown target={next} serverNow={now} />;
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

  const { next } = await getRevealTimes();
  const supabase = await createClient();
  const { data: pick, error } = await supabase
    .from("picks")
    .select("track_name, artist_name, album_art_url, preview_url, caption")
    .eq("user_id", user.id)
    .eq("reveal_at", new Date(next).toISOString())
    .maybeSingle();

  if (error) {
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
        {pick.preview_url && (
          <PreviewButton
            src={pick.preview_url}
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
