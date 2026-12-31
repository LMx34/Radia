"use client";

import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { useNow, usePrefersReducedMotion } from "@/features/reveal/clock";
import { useRevealPlaying } from "@/features/reveal/playing";
import { orderBar, PERSON_PARAM, personHref, yourMix, yourMixHref, type BarPerson, type YourMix } from "./bar";
import { FaceDisc, PlainDisc } from "./disc";
import type { LoadedBar } from "./load-bar";
import { useSeenAnswers } from "./seen";
import { mixState } from "./state";
import { primeStoryAudio } from "./story-audio";

type ReadyBar = Extract<LoadedBar, { status: "ready" }>;

// The Midweek Mix's story bar, at the very top of the Feed's content (it
// scrolls away with the Feed): "Midweek Mix" in handwriting, this week's
// prompt on the line below (whole, wrapping onto more lines if it's long:
// Lewis, 15 December 2026), then a row of CDs that scrolls sideways. First "Your mix" (see YourMix in bar.ts), then each of your
// people who has answered, unviewed (a rainbow rim) before viewed (silver),
// each with their photo in the middle and their name underneath.
//
// It follows the clock, so the row changes by itself when the mix closes
// (prompts can't be read before they open, so a new one shows at the next
// refresh), and answers viewed in the pop-out turn silver as soon as it
// closes (seen.ts). While the Sunday reveal is playing on the Feed the bar
// steps aside, coming back once you're at the top of the page afterwards
// (see reveal/playing.ts). Until the Feed has said, `reveal` (the Feed
// opened as the reveal, /feed?reveal=1) decides whether it will play: it
// does unless the phone asks for reduced motion.
export function StoryBar({ bar, reveal }: { bar: ReadyBar; reveal: boolean }) {
  const now = useNow(bar.now);
  const reduced = usePrefersReducedMotion();
  const playing = useRevealPlaying();
  const seen = useSeenAnswers(bar.you.id);
  if (playing === null ? reveal && !reduced : playing !== "over") return null;

  const open = mixState(bar.prompt, now) === "open";
  const answered = bar.you.answered;
  const mine = yourMix(open, answered);
  const people = orderBar(
    bar.people.map((person) => (person.answerId && seen.has(person.answerId) ? { ...person, viewed: true } : person)),
  );

  return (
    <section data-part="story-bar" aria-label="Midweek Mix" className="-mx-4 mb-5 border-b border-divider pb-3.5">
      <p className="px-4">
        <span className="block font-marker text-[15px] leading-tight text-wordmark">Midweek Mix</span>
        <span
          data-part="bar-prompt"
          className="mt-0.5 block text-[13px] leading-snug font-medium text-pretty break-words text-text"
        >
          {bar.prompt.prompt}
        </span>
      </p>
      {/* `relative` keeps the row a safe carousel: without it, each CD's
          screen-reader words (sr-only, which is position: absolute) are
          placed against the page, not the row, so its scroll box doesn't
          clip them and the CDs off to the right made the whole Feed wider
          than the screen (pinching on an iPhone could pull it sideways). */}
      <ul className="relative mt-3 flex gap-1.5 overflow-x-auto overscroll-x-contain px-3 pt-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <li className="shrink-0">
          <YourMixCd mix={mine} href={yourMixHref(bar.you.id, mine)} you={bar.you} />
        </li>
        {people.map((person) => (
          <li key={person.userId} className="shrink-0">
            <PersonCd person={person} href={personHref(person.userId)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

// Each CD with its name underneath: a link the width of a CD and a little
// more, that presses in when tapped (and lifts a little under a mouse).
const ITEM =
  "group flex w-[4.5rem] flex-col items-center gap-1.5 rounded-2xl pt-1 pb-0.5 transition-transform duration-150 ease-out active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac motion-reduce:transition-none";
const LIFT = "block transition-transform duration-150 ease-out group-hover:-translate-y-0.5 motion-reduce:transition-none";
const NAME = "max-w-full truncate px-0.5 text-xs leading-tight";

// A tap that goes straight to the stories readies their sound (see
// story-audio.ts).
const readiesSound = (href: string) => (href.includes(`${PERSON_PARAM}=`) ? primeStoryAudio : undefined);

const YOUR_MIX_WORDS: Record<YourMix, string> = {
  answer: "answer this week’s prompt",
  yours: "your answer",
  missed: "you missed this one",
};

function YourMixCd({ mix, href, you }: { mix: YourMix; href: string; you: ReadyBar["you"] }) {
  return (
    <Link href={href} data-part="your-mix" data-state={mix} onClick={readiesSound(href)} className={ITEM}>
      <span className={LIFT}>
        {mix === "yours" ? (
          <FaceDisc name={you.name} photo={you.photo} rim="mine" />
        ) : mix === "missed" ? (
          <PlainDisc className="size-[66px]" hole="bg-bg" />
        ) : (
          // Open and you haven't answered: it pulses until you do (Lewis,
          // 15 December 2026), unless the phone asks for reduced motion.
          <span
            aria-hidden="true"
            className="relative grid size-[66px] place-items-center rounded-full border-2 border-dashed border-text-muted/60 bg-surface motion-safe:animate-mix-pulse"
          >
            <Avatar name={you.name} photo={you.photo} size="story" own />
            <span className="absolute -right-0.5 -bottom-0.5 grid size-[22px] place-items-center rounded-full border-2 border-bg bg-lilac text-[15px] leading-none font-bold text-on-lilac">
              +
            </span>
          </span>
        )}
      </span>
      <span className={`${NAME} font-medium text-text`}>
        Your mix<span className="sr-only">: {YOUR_MIX_WORDS[mix]}</span>
      </span>
    </Link>
  );
}

function PersonCd({ person, href }: { person: BarPerson; href: string }) {
  const rim = person.viewed ? "viewed" : "new";
  return (
    <Link href={href} data-part="person" data-state={rim} onClick={readiesSound(href)} className={ITEM}>
      <span className={LIFT}>
        <FaceDisc name={person.name} photo={person.photo} rim={rim} />
      </span>
      <span className={`${NAME} ${person.viewed ? "text-text-muted" : "text-text"}`}>
        {person.name}
        <span className="sr-only">, {rim}</span>
      </span>
    </Link>
  );
}
