"use client";

import type { ReactNode } from "react";
import { Avatar } from "@/components/avatar";
import { ExplicitBadge } from "@/components/explicit-badge";
import { Disc } from "./disc";
import { MIX_LABEL } from "./prompt-card";
import { rackCount, stackNames, type RackAnswer, type RackCd } from "./rack";

export const ALONE = "Nobody else has answered yet. Check back later.";
export const NOBODY = "Nobody answered this one.";
export const UNLOADED = "Couldn’t load the answers. Close the mix and try again.";

const STATE_WORDS: Record<RackCd["state"], string> = { mine: "yours", new: "new", viewed: "viewed" };

// The rack: the meta line ("8 answers · 4 new"), then a CD for each song,
// three across. Tapping a CD opens the player at it. (When it closes is on
// the prompt card above, and only there.) With `onAdd` (it's open and you
// haven't answered), the first slot, where your CD will sit, is a blank one
// that opens the song search; the meta line never counts it.
export function RackSection({
  cds,
  answers,
  open,
  onOpen,
  onAdd,
  deal = false,
}: {
  cds: RackCd[];
  answers: RackAnswer[];
  open: boolean; // the mix is still open
  onOpen: (key: string) => void;
  onAdd?: () => void;
  deal?: boolean; // the CDs arrive one after another (not under reduced motion)
}) {
  const onlyYours = answers.length > 0 && answers.every((answer) => answer.mine);
  return (
    <section data-part="rack" className="mt-4">
      {/* With only the blank CD, there's nothing to count. */}
      {(answers.length > 0 || !onAdd) && (
        <p data-part="rack-meta" className={MIX_LABEL}>
          {rackCount(answers)}
        </p>
      )}
      {(cds.length > 0 || onAdd) && (
        <ul className={GRID}>
          {onAdd && (
            <Slot place={0} deal={deal}>
              <BlankDisc onAdd={onAdd} />
            </Slot>
          )}
          {cds.map((cd, place) => (
            <Slot key={cd.key} place={onAdd ? place + 1 : place} deal={deal}>
              <RackDisc cd={cd} onOpen={() => onOpen(cd.key)} />
            </Slot>
          ))}
        </ul>
      )}
      {answers.length === 0 && !open && <p className="mt-6 text-center text-sm text-text-muted">{NOBODY}</p>}
      {onlyYours && open && <p className="mt-5 text-center text-sm text-text-muted">{ALONE}</p>}
    </section>
  );
}

// In place of the rack when the answers couldn't be loaded. You can still add
// yours.
export function RackUnloaded({ onAdd }: { onAdd?: () => void }) {
  return (
    <>
      {onAdd && (
        <ul className={GRID}>
          <Slot place={0} deal={false}>
            <BlankDisc onAdd={onAdd} />
          </Slot>
        </ul>
      )}
      <p role="status" className="mt-6 text-center text-sm text-text-muted">
        {UNLOADED}
      </p>
    </>
  );
}

const GRID = "mt-3 grid grid-cols-3 gap-x-3 gap-y-5";

// A place on the rack. When the CDs deal in, each comes a moment after the
// one before it.
function Slot({ place, deal, children }: { place: number; deal: boolean; children: ReactNode }) {
  return (
    <li
      className={`min-w-0 ${deal ? "motion-safe:animate-[rise-in_0.5s_cubic-bezier(0.22,1,0.36,1)_both]" : ""}`}
      style={deal ? { animationDelay: `${Math.min(place, 8) * 60}ms` } : undefined}
    >
      {children}
    </li>
  );
}

// How a CD on the rack answers to a mouse, a tap and the keyboard.
const PRESS =
  "group block w-full text-left transition-transform duration-150 ease-out hover:-translate-y-0.5 active:translate-y-0 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-lilac motion-reduce:transition-none";

// Where your CD will sit (Lewis, 31 December 2026): dashed and pulsing like
// "Your mix" on the Feed's story bar, with a large plus and no photo.
function BlankDisc({ onAdd }: { onAdd: () => void }) {
  return (
    <button type="button" data-part="add-yours" onClick={onAdd} className={PRESS}>
      <span
        aria-hidden="true"
        className="grid aspect-square w-full place-items-center rounded-full border-2 border-dashed border-text-muted/60 bg-surface text-lilac motion-safe:animate-mix-pulse"
      >
        <svg viewBox="0 0 24 24" className="size-2/5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
          <path d="M12 4v16M4 12h16" />
        </svg>
      </span>
      <span className="mt-2 block text-[13px] leading-tight font-semibold">Add yours</span>
    </button>
  );
}

function RackDisc({ cd, onOpen }: { cd: RackCd; onOpen: () => void }) {
  const first = cd.answers[0];
  if (!first) return null;
  const names = stackNames(cd.answers.map((answer) => (answer.mine ? "You" : answer.name)));
  const count = cd.answers.length;
  return (
    <button
      type="button"
      data-part="cd"
      data-state={cd.state}
      data-count={count}
      aria-label={`${first.title} by ${first.artist}, ${names}, ${STATE_WORDS[cd.state]}`}
      onClick={onOpen}
      className={PRESS}
    >
      <span className="relative block">
        <Disc art={first.albumArt} rim={cd.state} className="w-full" />
        {count > 1 && (
          <span className="absolute top-0 right-0 rounded-full border border-line-strong bg-mix-card px-1.5 py-0.5 text-[11px] leading-none font-semibold text-text">
            {`×${count}`}
          </span>
        )}
        <span className="absolute right-[-2px] bottom-[-2px] flex -space-x-3">
          {cd.answers.slice(0, 3).map((answer) => (
            <span key={answer.id} className="rounded-full ring-2 ring-mix-bg">
              <Avatar name={answer.name} photo={answer.photo} size="sm" own={answer.mine} />
            </span>
          ))}
        </span>
      </span>
      <span className="mt-2 line-clamp-2 text-[13px] leading-tight font-semibold break-words">{names}</span>
      <span className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-text-muted">
        <span className="truncate">{first.title}</span>
        {first.explicit && <ExplicitBadge />}
      </span>
    </button>
  );
}
