"use client";

import { useState, type ReactNode } from "react";
import { CAPS_LABEL } from "@/components/buttons";
import { REVEAL_SCHEDULE } from "@/config";
import { MixCdPicture } from "@/features/mix/cd";
import { TORN_TAPE } from "@/features/mix/tape";
import { useNow } from "@/features/reveal/clock";
import { describeDaysLeft, weeklyTimesAround } from "@/features/reveal/weekly-time";
import { CountdownFace } from "@/features/stereo/countdown";
import { StereoPicture } from "@/features/stereo/stereo";

// The walkthrough's pictures: miniatures of Radia's own screens. They're
// decoration (hidden from screen readers, and nothing in them can be tapped),
// and every person, song and cover in them is made up.

const COVERS = {
  dusk: "bg-linear-to-br from-shimmer-pink via-rose to-rose-tint",
  tide: "bg-linear-to-tr from-lilac-tint via-shimmer-lilac to-shimmer-sky",
  sand: "bg-linear-to-b from-shimmer-butter via-rose-gold-light to-rose-gold-dark",
};
type CoverName = keyof typeof COVERS;

// Card 1: Home's own stereo, with its countdown, to tap, then a chosen song.
export function PickArt() {
  return (
    <div className="flex flex-col gap-3">
      <div className="relative mx-auto w-[222px]">
        <LiveStereo />
        {/* On the oval, the part that opens the picker, clear of all its lettering. */}
        <TapHere className="top-[76.5%] left-[47%] size-5" />
      </div>
      <div className="rounded-[14px] border border-line-strong bg-surface px-3.5 py-2 text-sm text-text">moth sea</div>
      <SongRow title="Moth Season" artist="Juno Vale" cover="tide" playing />
    </div>
  );
}

// Card 2: a post on the Feed, with the next one peeking in.
export function FeedArt() {
  return (
    <div className="mx-auto flex h-full w-[230px] flex-col gap-4 pt-5">
      <Post name="Maya" initial="M" title="Lamplight Parade" artist="The Cardigan Club" cover="dusk" likes={6} comments={3} />
      <Post name="Theo" initial="T" title="Moth Season" artist="Juno Vale" cover="tide" likes={4} comments={1} />
    </div>
  );
}

// Card 3: this week's prompt, and the CDs of who has answered.
export function MixArt() {
  return (
    <div className="flex flex-col gap-6">
      <p className="text-center font-marker text-2xl text-wordmark">Midweek Mix</p>
      <div className="relative rounded-[18px] border border-line bg-surface p-4">
        <span className="absolute -top-1.5 right-6 h-4 w-14 rotate-[4deg] bg-tape" style={{ clipPath: TORN_TAPE }} />
        <p className={CAPS_LABEL}>This week’s prompt</p>
        <p className="mt-1.5 text-lg leading-tight font-semibold text-balance">A song for driving home at 2am</p>
      </div>
      <div className="flex justify-between px-1">
        <Disc name="Maya" cover="dusk" />
        <Disc name="Theo" cover="sand" />
        <Disc name="Priya" cover="tide" />
      </div>
    </div>
  );
}

// Card 4: the CD to tap in Home's header, then the answer to send.
export function AnswerArt() {
  return (
    <div className="flex flex-col gap-7">
      <div className="flex items-center justify-between">
        <span className="relative">
          <MixCdPicture state="open" />
          <TapHere className="top-[62%] left-[62%] size-9" />
        </span>
        <span className="font-script text-[30px] leading-normal text-wordmark">Radia</span>
        <Initial className="size-11">Y</Initial>
      </div>
      <div className="flex flex-col gap-3">
        <SongRow title="Lamplight Parade" artist="The Cardigan Club" cover="dusk" />
        <span className="rounded-full bg-lilac py-2.5 text-center text-sm font-semibold text-on-lilac">
          Submit · this one’s final
        </span>
      </div>
    </div>
  );
}

// Home's stereo as it is right now, counting down to the next reveal.
function LiveStereo() {
  const [openedAt] = useState(() => Date.now());
  const now = useNow(openedAt);
  const { previous, next } = weeklyTimesAround(now, REVEAL_SCHEDULE);
  const secondsLeft = Math.ceil((next - now) / 1000);
  return (
    <StereoPicture
      live={{
        weekDone: (now - previous) / (next - previous),
        second: Math.floor(now / 1000),
        minute: Math.floor(now / 60_000),
        onAir: false,
        urgent: secondsLeft <= 60,
      }}
    >
      <CountdownFace secondsLeft={secondsLeft} days={describeDaysLeft(now, next, REVEAL_SCHEDULE.timeZone)} />
    </StereoPicture>
  );
}

function Post({
  name,
  initial,
  title,
  artist,
  cover,
  likes,
  comments,
}: {
  name: string;
  initial: string;
  title: string;
  artist: string;
  cover: CoverName;
  likes: number;
  comments: number;
}) {
  return (
    <div className="shrink-0">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Initial className="size-7 text-xs">{initial}</Initial>
        {name}
      </p>
      <div className={`relative mt-2 h-[150px] rounded-[14px] ${COVERS[cover]}`}>
        <Play className="absolute right-3 bottom-3 size-10" />
      </div>
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="min-w-0">
          <span className="block truncate text-sm font-semibold">{title}</span>
          <span className="block truncate text-xs text-text-muted">{artist}</span>
        </p>
        <p className="flex shrink-0 items-center gap-1 text-xs text-text-2">
          <svg viewBox="0 0 24 24" className="size-4 fill-rose">
            <path d="M12 20.5 4.2 12.9a5 5 0 0 1 7.1-7.1l.7.7.7-.7a5 5 0 0 1 7.1 7.1z" />
          </svg>
          {likes}
          <svg viewBox="0 0 24 24" className="ml-1.5 size-4 fill-none stroke-text-2" strokeWidth="2" strokeLinejoin="round">
            <path d="M4 5h16v11H10l-4 4v-4H4z" />
          </svg>
          {comments}
        </p>
      </div>
    </div>
  );
}

function SongRow({ title, artist, cover, playing = false }: { title: string; artist: string; cover: CoverName; playing?: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-[14px] border border-lilac bg-surface-raised p-2">
      <span className={`size-11 shrink-0 rounded-lg ${COVERS[cover]}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{title}</span>
        <span className="block truncate text-xs text-text-muted">{artist}</span>
      </span>
      {playing && <span className={CAPS_LABEL}>Preview</span>}
      <Play className="size-9" />
    </div>
  );
}

function Disc({ name, cover }: { name: string; cover: CoverName }) {
  return (
    <span className="flex flex-col items-center gap-1.5 text-xs font-medium">
      <span
        className="grid size-[74px] place-items-center rounded-full"
        style={{
          backgroundImage:
            "conic-gradient(from 30deg, var(--color-shimmer-pink), var(--color-shimmer-lilac), var(--color-shimmer-sky), var(--color-shimmer-butter), var(--color-shimmer-pink))",
        }}
      >
        <span className={`grid size-[62px] place-items-center rounded-full ${COVERS[cover]}`}>
          <span className="size-3 rounded-full bg-bg" />
        </span>
      </span>
      {name}
    </span>
  );
}

function Initial({ className, children }: { className: string; children: ReactNode }) {
  return <span className={`grid shrink-0 place-items-center rounded-full bg-avatar font-semibold text-text-2 ${className}`}>{children}</span>;
}

function Play({ className }: { className: string }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full bg-lilac text-on-lilac ${className}`}>
      <svg viewBox="0 0 24 24" className="size-1/2 fill-current">
        <path d="M8 5v14l11-7z" />
      </svg>
    </span>
  );
}

// Where to tap: a fingertip's ring.
function TapHere({ className }: { className: string }) {
  return (
    <span className={`absolute grid place-items-center rounded-full border-2 border-lilac bg-lilac/25 ${className}`}>
      <span className="aspect-square w-2/5 rounded-full bg-lilac" />
    </span>
  );
}
