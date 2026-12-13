"use client";

import { Avatar } from "@/components/avatar";
import { CAPS_LABEL } from "@/components/buttons";
import { ExplicitBadge } from "@/components/explicit-badge";
import { Disc } from "./disc";
import { rackCount, stackNames, type RackAnswer, type RackCd } from "./rack";

export const ALONE = "Nobody else has answered yet. Pull down to check again.";
export const NOBODY = "Nobody answered this one.";
export const UNLOADED = "Couldn’t load the answers. Pull down to try again.";

const STATE_WORDS: Record<RackCd["state"], string> = { mine: "yours", new: "new", viewed: "viewed" };

// The rack: the meta line ("8 answers · 4 new", and when it closes), then a
// CD for each song, three across. Tapping a CD opens the player at it.
export function RackSection({
  cds,
  answers,
  closes,
  open,
  onOpen,
  deal = false,
}: {
  cds: RackCd[];
  answers: RackAnswer[];
  closes: string; // "Closes Thu 11:59pm" or "Closed"
  open: boolean; // the mix is still open
  onOpen: (key: string) => void;
  deal?: boolean; // the CDs arrive one after another (not under reduced motion)
}) {
  const onlyYours = answers.length > 0 && answers.every((answer) => answer.mine);
  return (
    <section data-part="rack" className="mt-4">
      <p data-part="rack-meta" className="flex items-baseline justify-between gap-3">
        <span className={CAPS_LABEL}>{rackCount(answers)}</span>
        <span className="text-xs text-text-muted">{closes}</span>
      </p>
      {cds.length > 0 && (
        <ul className="mt-3 grid grid-cols-3 gap-x-3 gap-y-5">
          {cds.map((cd, place) => (
            <li
              key={cd.key}
              className={`min-w-0 ${deal ? "motion-safe:animate-[rise-in_0.5s_cubic-bezier(0.22,1,0.36,1)_both]" : ""}`}
              style={deal ? { animationDelay: `${Math.min(place, 8) * 60}ms` } : undefined}
            >
              <RackDisc cd={cd} onOpen={() => onOpen(cd.key)} />
            </li>
          ))}
        </ul>
      )}
      {answers.length === 0 && !open && <p className="mt-6 text-center text-sm text-text-muted">{NOBODY}</p>}
      {onlyYours && open && <p className="mt-5 text-center text-sm text-text-muted">{ALONE}</p>}
    </section>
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
      className="group block w-full text-left transition-transform duration-150 ease-out hover:-translate-y-0.5 active:translate-y-0 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-lilac motion-reduce:transition-none"
    >
      <span className="relative block">
        <Disc art={first.albumArt} rim={cd.state} className="w-full" />
        {count > 1 && (
          <span className="absolute top-0 right-0 rounded-full border border-line-strong bg-surface px-1.5 py-0.5 text-[11px] leading-none font-semibold text-text">
            {`×${count}`}
          </span>
        )}
        <span className="absolute right-[-2px] bottom-[-2px] flex -space-x-3">
          {cd.answers.slice(0, 3).map((answer) => (
            <span key={answer.id} className="rounded-full ring-2 ring-surface">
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
