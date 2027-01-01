"use client";

import {
  createContext,
  startTransition,
  useContext,
  useEffect,
  useOptimistic,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { BottomSheet } from "@/components/bottom-sheet";
import type { Post } from "@/features/posts/card";
import { POST_FRAME } from "@/features/posts/frame";
import { LikersList } from "@/features/reactions/likers-list";
import type { Person } from "@/features/reactions/types";
import { LIKE_NOT_SAVED } from "@/features/reactions/use-likes";
import { setGoldenRecord } from "./actions";
import { RecordIcon } from "./record-icon";
import { goldenRecordsLabel, hiddenGiversLine } from "./rules";

// Giving your golden record: one a week, to one post. Tapping a post's record
// gives it yours (moving it there from another), and tapping it again takes it
// back. It changes on screen at once, on every post it touches, and saves in
// the background; if that fails, it goes back and a short note says so.
//
// GoldenRecordChoice goes round the posts that share the choice, and GoldenCard
// round each of them; the button, number and note read what they need from it.

type Chosen = { pickId: string; author: string };
type Note = { pickId: string; text: string; failed: boolean };
type Choice = {
  saved: Chosen | null; // as the page was loaded, which its counts include
  shown: Chosen | null; // including one still saving
  pops: number; // how many times you've given it here, to replay the icon's pop
  note: Note | null;
  choose: (post: Chosen, chosen: boolean) => void;
};

const ChoiceContext = createContext<Choice | null>(null);

// How long a note stays (ms).
const NOTE_MS = 5000;

export function GoldenRecordChoice({ current, children }: { current: Chosen | null; children: ReactNode }) {
  // Once saved, the page's fresh data takes over; if it couldn't be saved,
  // this falls back to it by itself.
  const [shown, show] = useOptimistic(current, (_: Chosen | null, next: Chosen | null) => next);
  const [pops, setPops] = useState(0);
  const [note, setNote] = useState<Note | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);

  function choose(post: Chosen, chosen: boolean) {
    const moving = chosen && shown !== null && shown.pickId !== post.pickId;
    if (chosen) setPops((count) => count + 1);
    setNote(
      moving
        ? { pickId: post.pickId, text: `Your golden record moved here from ${shown.author}’s pick.`, failed: false }
        : null,
    );
    const attempt = ++latest.current;
    startTransition(async () => {
      show(chosen ? post : null);
      let ok = false;
      try {
        ok = (await setGoldenRecord(post.pickId, chosen)).ok;
      } catch {
        // Offline, say: it goes back.
      }
      // Only about the last tap: an earlier one no longer matters.
      if (!ok && attempt === latest.current) setNote({ pickId: post.pickId, text: LIKE_NOT_SAVED, failed: true });
    });
  }

  return <ChoiceContext value={{ saved: current, shown, pops, note, choose }}>{children}</ChoiceContext>;
}

type Card = {
  pickId: string;
  author: string;
  isYours: boolean;
  you?: Person;
  canChange: boolean;
  chosen: boolean; // by you
  count: number; // everyone's, including one of yours still saving
  givers: Person[]; // those you may see, newest first
};
const CardContext = createContext<Card | null>(null);

// A post's <article>. On the one you chose, a gold border goes round the
// whole post, glowing softly. It's drawn over the edge, so nothing moves.
export function GoldenCard({
  pickId,
  author,
  isYours,
  you,
  golden,
  tint,
  style,
  children,
}: {
  pickId: string;
  author: string;
  isYours: boolean;
  you?: Person;
  golden: NonNullable<Post["golden"]>;
  tint?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const choice = useContext(ChoiceContext);
  const chosen = choice?.shown?.pickId === pickId;
  // The page's own numbers already count the choice it was loaded with.
  const counted = choice?.saved?.pickId === pickId;
  const count = Math.max(0, golden.count + Number(chosen) - Number(counted));
  let givers = golden.givers;
  if (chosen !== counted && you) {
    const others = givers.filter((person) => person.id !== you.id);
    givers = chosen ? [you, ...others] : others;
  }
  return (
    <article
      aria-label={`${author}’s pick`}
      data-post={pickId}
      data-tint={tint}
      data-golden={chosen ? "" : undefined}
      className={
        chosen
          ? "relative isolate overflow-hidden rounded-[18px] pb-px shadow-[0_0_22px_-4px_color-mix(in_srgb,var(--color-gold)_55%,transparent)]"
          : POST_FRAME
      }
      style={style}
    >
      <CardContext value={{ pickId, author, isYours, you, canChange: golden.canChange, chosen, count, givers }}>
        {children}
      </CardContext>
      {chosen && <span aria-hidden="true" className="gold-edge pointer-events-none absolute inset-0 z-30 rounded-[18px]" />}
    </article>
  );
}

const COUNT_BUTTON = "flex h-11 min-w-11 items-center rounded-full text-sm font-semibold tabular-nums transition active:scale-90";

// In the action row: the record to tap, then how many the post has, which
// opens who gave one. Where you can't give one (your own post, or a week
// that's over), a gold record with the number, and nothing without any.
export function GoldenRecordButton() {
  const choice = useContext(ChoiceContext);
  const card = useContext(CardContext);
  const [open, setOpen] = useState(false);
  if (!choice || !card) return null;
  const { pickId, author, isYours, you, canChange, chosen, count, givers } = card;
  const canGive = canChange && !isYours;
  // On your own post the database gives you everyone.
  const hidden = isYours ? null : hiddenGiversLine(count, givers.length);

  return (
    <>
      {canGive && (
        <button
          type="button"
          data-action="golden-record"
          aria-pressed={chosen}
          aria-label={`Give ${author}’s pick your golden record`}
          onClick={() => choice.choose({ pickId, author }, !chosen)}
          className="grid size-11 shrink-0 place-items-center rounded-full text-text transition hover:text-lilac-hover active:scale-90"
        >
          <span
            key={chosen ? `on-${choice.pops}` : "off"}
            className={chosen && choice.pops > 0 ? "motion-safe:animate-heart-pop" : undefined}
          >
            <RecordIcon gold={chosen} />
          </span>
        </button>
      )}
      {count > 0 && (
        <button
          type="button"
          data-golden-count
          aria-label={`${goldenRecordsLabel(count)}: see who gave one`}
          onClick={() => setOpen(true)}
          className={`${COUNT_BUTTON} ${canGive ? "" : "gap-1.5 px-2.5"} ${chosen || !canGive ? "text-gold-light" : "text-text"}`}
        >
          {!canGive && <RecordIcon gold />}
          {/* Close beside the record, while its button stays clear of it. */}
          <span className={canGive ? "-ml-1" : undefined}>{count}</span>
        </button>
      )}
      {open && (
        <BottomSheet title="Golden records" onClose={() => setOpen(false)}>
          <LikersList
            likers={givers}
            you={you ?? { id: "", name: null, photo: null }}
            onOpenProfile={() => setOpen(false)}
            mark={<RecordIcon gold className="size-5" />}
          />
          {hidden && <p className="px-2 py-3 text-sm text-text-muted">{hidden}</p>}
        </BottomSheet>
      )}
    </>
  );
}

// Under the action row, for a few seconds: where your golden record moved
// from, or that it couldn't be saved.
export function GoldenRecordNote() {
  const note = useContext(ChoiceContext)?.note;
  const card = useContext(CardContext);
  if (!note || note.pickId !== card?.pickId) return null;
  return (
    <p role="status" className={`mt-0.5 mb-1 text-xs ${note.failed ? "text-rose-tint-text" : "text-gold-light"}`}>
      {note.text}
    </p>
  );
}
