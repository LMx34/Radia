"use client";

import { useActionState, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { CAPS_LABEL, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/buttons";
import { ExplicitBadge } from "@/components/explicit-badge";
import { requestRefresh } from "@/components/pull-to-refresh";
import { captionLength, MAX_CAPTION_LENGTH } from "@/features/pick/rules";
import { Cover, SongResults, SongSearchBox, useSongSearch } from "@/features/pick/search";
import { recordMixOpen } from "@/features/analytics/mix-events";
import { useNow } from "@/features/reveal/clock";
import type { MixAnswerer } from "@/lib/db/mix";
import type { Row } from "@/lib/db/types";
import { isExplicitPick } from "@/lib/music/schema";
import type { SongSummary } from "@/lib/music/service";
import { saveMixCaption, submitMixAnswer, type MixFormState } from "./actions";
import { answerersLine } from "./answerers";
import { useMixBack } from "./back";
import { closesLabel, deadlineLabel } from "./closes";
import type { LoadedMix } from "./load";
import type { AnswerDetails, LoadedRack } from "./load-rack";
import { PlayerView, sourcesFor } from "./player-view";
import { buildRack, newCount, playLabel, playQueue, playQueueAt, type RackAnswer } from "./rack";
import { RackSection, UNLOADED } from "./rack-view";
import { markMixViewed } from "./view-actions";
import { ALREADY_ANSWERED, MIX_CLOSED } from "./messages";
import { noteSeen } from "./seen";
import { searchMakesRoom, SETTLE_MS } from "./search-room";
import { mixState } from "./state";
import { useStoryAudio, useStoryAudioElement } from "./story-audio";
import { TORN_TAPE } from "./tape";
import { mixView } from "./view";

type Ready = Extract<LoadedMix, { status: "ready" }>;

// The panel fills the pop-out under its top bar: the pinned prompt (which
// never scrolls), then a scrolling part (where pulling down refreshes), and,
// while answering, the caption and Submit pinned at the bottom. On a phone,
// while you search, the prompt and the caption and Submit step aside to make
// room for the results above the keyboard (see search-room.ts).
const PANEL = "flex min-h-0 flex-1 flex-col";
const SCROLL = "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4";

const RACK_SOON = "Everyone’s answers will show here soon.";

// Everything in the Midweek Mix pop-out under its top bar, for the mix as
// loaded (loadMix). Which view it shows is named by data-view:
// - "error": it couldn't be loaded (pull down to try again);
// - "empty": no prompt has opened yet;
// - otherwise the prompt is pinned at the top (stepping aside while you
//   search on a phone), and mixView decides between
//   "answer", "answered" and "missed" from your answer and the clock, which
//   starts at the server's (mix.now) and keeps ticking, so the view changes
//   by itself when the mix closes.
//
// `rack` is everyone's answers (loadRack), shown in the "answered" and
// "missed" views; without it those views keep a line saying they're coming
// (and the panel asks the page to load them). `details` is what the player
// needs about each answer (caption, previews, Spotify link). `person` (a
// user ID, from /mix?person=…, as the Feed's story bar links) opens the
// stories at that person's answer straight away, if it can be seen; back
// from there is the rack.
export function MixPanel({
  mix,
  rack,
  details = {},
  person = null,
}: {
  mix: LoadedMix;
  rack?: LoadedRack;
  details?: Record<string, AnswerDetails>;
  person?: string | null;
}) {
  // Opening the pop-out while the prompt is taking answers counts as opening
  // the mix, for the admin centre (the database keeps the first per prompt).
  const openPromptId = mix.status === "ready" && mixState(mix.prompt, mix.now) === "open" ? mix.prompt.id : null;
  useEffect(() => {
    if (openPromptId) recordMixOpen(openPromptId);
  }, [openPromptId]);

  if (mix.status === "error") {
    return (
      <div data-view="error" className={PANEL}>
        <div data-pull-scroll className={SCROLL}>
          <p className="px-4 pt-10 text-center text-balance text-text-2">
            Couldn’t load the Midweek Mix. Pull down to try again.
          </p>
        </div>
      </div>
    );
  }
  if (mix.status === "empty") {
    return (
      <div data-view="empty" className={PANEL}>
        {/* The card sits in the middle of the pop-out (Lewis, 14 December 2026),
            or at the top if the pop-out is too short for it, so it's never cut
            off. Browsers without "safe" (iOS before 17.6) keep plain centring:
            Tailwind puts justify-center-safe after justify-center. */}
        <div data-pull-scroll className={`${SCROLL} flex flex-col justify-center justify-center-safe`}>
          <p className="rounded-[18px] bg-surface-raised p-4 text-center text-[19px] leading-snug font-semibold text-balance">
            The first Midweek Mix drops on Tuesday
          </p>
        </div>
      </div>
    );
  }
  return <ReadyPanel mix={mix} rack={rack} details={details} person={person} />;
}

// What the pop-out is showing in the "answered" and "missed" views: the rack,
// or the stories at one of their answers (its comments are underneath).
type Mode = { kind: "rack" } | { kind: "player"; queue: RackAnswer[]; index: number };

function ReadyPanel({
  mix,
  rack,
  details,
  person,
}: {
  mix: Ready;
  rack?: LoadedRack;
  details: Record<string, AnswerDetails>;
  person: string | null;
}) {
  const now = useNow(mix.now);
  const router = useRouter();
  const view = mixView(mix.prompt, mix.answer !== null, now);
  const inRack = view === "answered" || view === "missed";
  const ready = rack?.status === "ready" ? rack : null;
  // Submit's result is kept here, above the views: when the database refuses
  // an answer because the mix has closed or you'd already answered, the page
  // refreshes into "missed" or "answered" at the same moment, and the message
  // has to outlive the answering view to be seen. Only those two carry over:
  // any other message belongs to the answering view.
  const [submitted, submit, submitting] = useActionState<MixFormState, FormData>(submitMixAnswer, {});

  // Opened at someone's answer (`person`): the stories start there, with
  // that answer's preview.
  const [opening] = useState(() => {
    const at = person && inRack && ready ? playQueueAt(buildRack(ready.answers), person) : null;
    if (!at) return null;
    const mode: Mode = { kind: "player", queue: at.queue, index: at.start };
    return { mode, sources: sourcesFor(at.queue[at.start], details) };
  });
  const [mode, setMode] = useState<Mode>(opening?.mode ?? { kind: "rack" });
  // The rack's CDs deal in the first time it shows, not again when you come
  // back to it from the stories.
  const [dealt, setDealt] = useState(false);
  // The stories' sound: one audio element for every answer (see
  // story-audio.ts).
  const audioRef = useStoryAudioElement();
  const audio = useStoryAudio(audioRef);
  // Answers the player has shown you, on top of what the page says you'd
  // viewed, so the rack is up to date when you come back to it.
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const marked = useRef(new Set<string>());

  const answers = useMemo(
    () => (ready ? ready.answers.map((answer) => (seen.has(answer.id) ? { ...answer, viewed: true } : answer)) : []),
    [ready, seen],
  );
  const cds = useMemo(() => buildRack(answers), [answers]);

  // The mix closed while you were on the answering view: its answers were
  // never loaded, so ask the page for them (once).
  const asked = useRef(false);
  useEffect(() => {
    if (!rack && view !== "answer" && !asked.current) {
      asked.current = true;
      requestRefresh(() => router.refresh());
    }
  }, [rack, view, router]);

  // Opened at someone's answer: its preview starts as the pop-out opens (the
  // tap on the Feed's bar readied the sound for it, see story-audio.ts).
  // Both are fixed for the panel's life, so this runs as it opens (and again
  // if React mounts it twice, as it does while developing, which pauses the
  // sound in between).
  const { start: startAudio } = audio;
  useEffect(() => {
    if (opening) startAudio(opening.sources, { tapped: false });
  }, [opening, startAudio]);

  function shown(answer: RackAnswer) {
    if (answer.mine) return;
    // For the Feed's story bar, behind the pop-out.
    if (ready) noteSeen(ready.you.id, answer.id);
    if (answer.viewed || marked.current.has(answer.id)) return;
    marked.current.add(answer.id);
    setSeen((current) => new Set(current).add(answer.id));
    void markMixViewed(answer.id).catch(() => {});
  }

  // Opening the stories starts the first preview from this very tap (see
  // story-audio.ts).
  function openPlayer(choice: "new" | "all" | { cd: string }) {
    const { queue, start } = playQueue(cds, choice);
    if (queue.length === 0) return;
    audio.start(sourcesFor(queue[start], details));
    setDealt(true);
    setMode({ kind: "player", queue, index: start });
  }

  const stage = inRack && ready && mode.kind !== "rack" ? mode : null;
  const closes = closesLabel(mix.prompt.closes_at, now);
  const open = mixState(mix.prompt, now) === "open";
  const fresh = newCount(answers);
  const racked = inRack && rack;

  // In the stories, the pop-out's back arrow (and Esc) steps back to the
  // rack rather than closing the pop-out.
  const { stop } = audio;
  const toRack = useCallback(() => {
    stop();
    setMode({ kind: "rack" });
    return true;
  }, [stop]);
  useMixBack(stage ? toRack : null);
  // Whenever the stories go away (back to the rack, or a refresh that
  // couldn't load the answers), so does their sound.
  const inStories = stage !== null;
  useEffect(() => {
    if (!inStories) stop();
  }, [inStories, stop]);

  return (
    <div data-view={view} className={PANEL}>
      {/* Answering pins its own, as it steps aside while you search. */}
      {stage || view === "answer" ? null : <PromptCard prompt={mix.prompt} now={now} />}
      {view === "answer" ? (
        <Answering
          prompt={mix.prompt}
          now={now}
          answerers={mix.answerers}
          error={submitted.error}
          submit={submit}
          submitting={submitting}
        />
      ) : stage && ready ? (
        <PlayerView
          queue={stage.queue}
          index={stage.index}
          details={details}
          comments={ready.comments}
          you={ready.you}
          prompt={mix.prompt.prompt}
          now={now}
          audio={audio}
          onIndex={(index) => setMode({ ...stage, index })}
          onRack={toRack}
          onShown={shown}
        />
      ) : view === "answered" && mix.answer ? (
        <>
          <YourAnswer
            answer={mix.answer}
            notice={submitted.error === ALREADY_ANSWERED ? submitted.error : undefined}
            placeholder={!racked}
            above={
              racked && (
                <RackOrError
                  rack={rack}
                  cds={cds}
                  answers={answers}
                  closes={closes}
                  open={open}
                  deal={!dealt}
                  onOpen={(key) => openPlayer({ cd: key })}
                />
              )
            }
          />
          {ready && answers.length > 0 && <PlayBar label={playLabel(fresh)} onPlay={() => openPlayer(fresh > 0 ? "new" : "all")} />}
        </>
      ) : (
        <>
          <div data-pull-scroll className={SCROLL}>
            <Notice text={submitted.error === MIX_CLOSED ? submitted.error : undefined} />
            <p className="mt-8 text-center text-[17px] font-semibold">You missed this one.</p>
            {racked ? (
              <RackOrError
                rack={rack}
                cds={cds}
                answers={answers}
                closes={closes}
                open={open}
                deal={!dealt}
                onOpen={(key) => openPlayer({ cd: key })}
              />
            ) : (
              <p className="mt-2 text-center text-sm text-text-muted">{RACK_SOON}</p>
            )}
          </div>
          {ready && answers.length > 0 && <PlayBar label={playLabel(fresh)} onPlay={() => openPlayer(fresh > 0 ? "new" : "all")} />}
        </>
      )}
    </div>
  );
}

// The rack, or a line saying it couldn't be loaded.
function RackOrError({
  rack,
  cds,
  answers,
  closes,
  open,
  deal,
  onOpen,
}: {
  rack: LoadedRack;
  cds: ReturnType<typeof buildRack>;
  answers: RackAnswer[];
  closes: string;
  open: boolean;
  deal: boolean;
  onOpen: (key: string) => void;
}) {
  if (rack.status === "error") {
    return (
      <p role="status" className="mt-6 text-center text-sm text-text-muted">
        {UNLOADED}
      </p>
    );
  }
  return <RackSection cds={cds} answers={answers} closes={closes} open={open} deal={deal} onOpen={onOpen} />;
}

// The one lilac button of the view, pinned under the rack.
function PlayBar({ label, onPlay }: { label: string; onPlay: () => void }) {
  return (
    <div className="shrink-0 border-t border-divider px-4 pt-3 pb-3">
      <button type="button" onClick={onPlay} className={`w-full ${PRIMARY_BUTTON}`}>
        {label}
      </button>
    </div>
  );
}

// Why your answer wasn't saved, once the view has moved on from answering.
function Notice({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p role="alert" className="mt-4 px-1 text-sm font-medium text-rose-tint-text">
      {text}
    </p>
  );
}

// This week's prompt, pinned at the top, taped up like a note in a mixtape
// case. Swiping down on it closes the pop-out (data-drag-handle), so it
// doesn't scroll or pan.
function PromptCard({ prompt, now }: { prompt: Row<"mix_prompts">; now: number }) {
  const deadline = deadlineLabel(prompt.closes_at, now);
  return (
    <section
      data-part="prompt"
      data-drag-handle
      className="relative mx-4 mb-1 shrink-0 touch-none rounded-[18px] bg-surface-raised p-4 select-none"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-1.5 right-6 h-4 w-14 rotate-[4deg] bg-tape shadow-sm shadow-black/30"
        style={{ clipPath: TORN_TAPE, backgroundImage: "linear-gradient(180deg, rgb(255 255 255 / 0.2), transparent 55%)" }}
      />
      <p className={CAPS_LABEL}>This week’s prompt</p>
      <p className="mt-1.5 text-[21px] leading-tight font-semibold text-balance break-words">{prompt.prompt}</p>
      {deadline === null ? (
        <p className="mt-2 text-sm text-text-muted">Closed</p>
      ) : (
        // While it's open, the deadline stands out in rose, Radia's colour
        // for urgency, with a clock (Lewis, 15 December 2026).
        <p data-part="deadline" className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-rose">
          <ClockIcon />
          {deadline}
        </p>
      )}
    </section>
  );
}

function ClockIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </svg>
  );
}

// Open, and you haven't answered: the prompt (pinned at the top), who has
// answered, the search, and (pinned at the bottom) the caption and Submit.
// Two taps: a result, then Submit.
function Answering({
  prompt,
  now,
  answerers,
  error,
  submit,
  submitting,
}: {
  prompt: Row<"mix_prompts">;
  now: number;
  answerers: MixAnswerer[];
  error?: string;
  submit: (formData: FormData) => void;
  submitting: boolean;
}) {
  const [selected, setSelected] = useState<SongSummary | null>(null);
  const [caption, setCaption] = useState("");
  // On a phone, while you search, the rest steps aside so the results have
  // room above the keyboard, until the search is settled (see search-room.ts).
  // Everything comes back then, and the chosen song is kept in view.
  const [focused, setFocused] = useState(false);
  const [phone, setPhone] = useState(false);
  const [settled, setSettled] = useState(true);
  // Which time the box has had the keyboard, so a wait from an earlier time
  // (see SETTLE_MS) is dropped.
  const focusCount = useRef(0);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(settleTimer.current), []);
  // A new search clears the song you'd selected.
  const search = useSongSearch({ onQueryChange: () => setSelected(null) });
  const makingRoom = searchMakesRoom({ phone, focused, query: search.query, settled });
  const length = captionLength(caption);

  // On a phone, keeps the chosen song in view whenever the part it scrolls
  // in changes size: when the prompt, who has answered and the caption and
  // Submit come back above and below it, the keyboard going, or the keyboard
  // coming up for the caption. (On a computer nothing moves.)
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || !phone || !selected || makingRoom) return;
    const keepInView = () => {
      const row = scroller.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!row) return;
      const box = scroller.getBoundingClientRect();
      const song = row.getBoundingClientRect();
      if (song.bottom > box.bottom - 8) scroller.scrollTop += song.bottom - box.bottom + 8;
      else if (song.top < box.top + 8) scroller.scrollTop -= box.top + 8 - song.top;
    };
    keepInView();
    const observer = new ResizeObserver(keepInView);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [phone, selected, makingRoom]);

  // Making room takes who has answered away from above the search box, and
  // iPhones don't adjust the scroll for that, so the list goes back to the
  // top: the box sits under the top bar.
  useLayoutEffect(() => {
    if (makingRoom) scrollRef.current?.scrollTo({ top: 0 });
  }, [makingRoom]);

  function startSearching() {
    setPhone(window.matchMedia("(pointer: coarse)").matches);
    setFocused(true);
    setSettled(false);
    focusCount.current += 1;
    clearTimeout(settleTimer.current);
  }

  // The keyboard going settles the search only if a song is still chosen
  // from before, and only after a moment, so a tap on a result lands first.
  function stopTyping() {
    setFocused(false);
    if (!selected) return;
    const count = focusCount.current;
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      if (focusCount.current === count) setSettled(true);
    }, SETTLE_MS);
  }

  // Choosing a song settles the search and puts the keyboard away (if
  // tapping it hasn't already), so the caption and Submit show.
  function choose(track: SongSummary) {
    setSelected(track);
    setSettled(true);
    if (document.activeElement instanceof HTMLElement && document.activeElement.id === "mix-search") {
      document.activeElement.blur();
    }
  }

  return (
    <>
      {!makingRoom && <PromptCard prompt={prompt} now={now} />}
      <div ref={scrollRef} data-pull-scroll className={SCROLL}>
        {!makingRoom && <Answerers people={answerers} />}
        <div className={makingRoom ? "mt-1" : "mt-5"}>
          <SongSearchBox
            search={search}
            id="mix-search"
            label="Your answer"
            quiet={phone}
            onFocus={startSearching}
            onBlur={stopTyping}
          />
        </div>
        <SongResults search={search} onChoose={choose} selectedId={selected?.id ?? null} />
      </div>

      <form
        action={submit}
        className={`shrink-0 flex-col gap-1.5 border-t border-divider px-4 pt-3 pb-3 ${makingRoom ? "hidden" : "flex"}`}
      >
        <input type="hidden" name="promptId" value={prompt.id} />
        <input type="hidden" name="trackId" value={selected?.id ?? ""} />
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor="mix-caption" className="text-sm font-medium text-text-2">
            Why this one? <span className="font-normal text-text-muted">(optional)</span>
          </label>
          <CaptionCount id="mix-caption-count" length={length} />
        </div>
        <textarea
          id="mix-caption"
          name="caption"
          rows={2}
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
          aria-describedby="mix-caption-count"
          className={TEXTAREA}
        />
        <p aria-live="polite" className="text-sm font-medium text-rose-tint-text empty:hidden">
          {error}
        </p>
        <button type="submit" disabled={!selected || submitting} className={`mt-1 ${PRIMARY_BUTTON}`}>
          {submitting ? "One moment…" : "Submit · this one’s final"}
        </button>
        <p className="text-center text-xs text-text-muted">You can still edit your caption afterwards.</p>
      </form>
    </>
  );
}

// Your people who have answered (up to five avatars, overlapping, earliest
// first), and the line naming them. Never what they chose.
function Answerers({ people }: { people: MixAnswerer[] }) {
  const shown = people.slice(0, 5);
  return (
    <div className="mt-3 flex items-center gap-3">
      {shown.length > 0 && (
        <div className="flex shrink-0 -space-x-2.5">
          {shown.map((person) => (
            <span key={person.person_id} className="rounded-full ring-2 ring-surface">
              <Avatar name={person.person_name} photo={person.person_photo} size="sm" />
            </span>
          ))}
        </div>
      )}
      <p className="text-sm leading-snug text-text-2">{answerersLine(people.map((person) => person.person_name))}</p>
    </div>
  );
}

// You've answered (open or closed): your song, which can't change, and your
// caption, which you can add or edit at any time. `above` is the rack, shown
// first; without one, `placeholder` says everyone's answers will show here
// soon. `notice` says why an answer just sent wasn't saved (you'd already
// answered).
function YourAnswer({
  answer,
  notice,
  above,
  placeholder = true,
}: {
  answer: Row<"mix_answers">;
  notice?: string;
  above?: ReactNode; // the rack, which comes first
  placeholder?: boolean; // "answers will show here soon", while there's no rack
}) {
  const [editing, setEditing] = useState(false);
  return (
    <div data-pull-scroll className={SCROLL}>
      <Notice text={notice} />
      {above}
      <p className={`mt-6 ${CAPS_LABEL}`}>Your answer</p>
      <div className="mt-2 flex items-center gap-3 rounded-[14px] border border-line bg-surface-raised p-2">
        <Cover
          src={answer.album_art_url}
          size={56}
          alt={`Album cover for ${answer.album_name}`}
          className="size-14 rounded-[10px]"
        />
        <div className="min-w-0">
          <p className="flex min-w-0 items-center gap-1.5 font-semibold">
            <span className="truncate">{answer.track_name}</span>
            {isExplicitPick(answer) && <ExplicitBadge />}
          </p>
          <p className="truncate text-sm text-text-muted">{answer.artist_name}</p>
        </div>
      </div>

      {editing ? (
        <CaptionEditor answer={answer} onDone={() => setEditing(false)} />
      ) : (
        <>
          {answer.caption && <p className="mt-3 px-1 text-sm break-words text-text-2">“{answer.caption}”</p>}
          <button type="button" onClick={() => setEditing(true)} className={`mt-3 w-full ${SECONDARY_BUTTON}`}>
            {answer.caption ? "Edit caption" : "Add caption"}
          </button>
        </>
      )}

      {placeholder && <p className="mt-8 text-center text-sm text-text-muted">{RACK_SOON}</p>}
    </div>
  );
}

// The caption box, in place: Save caption (empty removes it) or Cancel.
function CaptionEditor({ answer, onDone }: { answer: Row<"mix_answers">; onDone: () => void }) {
  const [caption, setCaption] = useState(answer.caption ?? "");
  const [state, formAction, pending] = useActionState<MixFormState, FormData>(async (previous, formData) => {
    const result = await saveMixCaption(previous, formData);
    if (result.saved) onDone();
    return result;
  }, {});
  const length = captionLength(caption);

  return (
    <form action={formAction} className="mt-3 flex flex-col gap-1.5">
      <input type="hidden" name="answerId" value={answer.id} />
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor="mix-caption-edit" className="text-sm font-medium text-text-2">
          Why this one? <span className="font-normal text-text-muted">(optional)</span>
        </label>
        <CaptionCount id="mix-caption-edit-count" length={length} />
      </div>
      <textarea
        id="mix-caption-edit"
        name="caption"
        rows={3}
        value={caption}
        onChange={(event) => setCaption(event.target.value)}
        aria-describedby="mix-caption-edit-count"
        autoFocus
        className={TEXTAREA}
      />
      <p aria-live="polite" className="text-sm font-medium text-rose-tint-text empty:hidden">
        {state.error}
      </p>
      <div className="mt-1 grid grid-cols-2 gap-2">
        <button type="button" onClick={onDone} className={SECONDARY_BUTTON}>
          Cancel
        </button>
        <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
          {pending ? "One moment…" : "Save caption"}
        </button>
      </div>
    </form>
  );
}

const TEXTAREA =
  "resize-none rounded-[14px] border border-line-strong bg-surface px-4 py-2.5 text-base text-text outline-none transition placeholder:text-text-muted focus:border-focus focus:ring-2 focus:ring-lilac/20";

// "N / 150", counted the way the server and database count (an emoji is
// one), turning rose past the limit.
function CaptionCount({ id, length }: { id: string; length: number }) {
  return (
    <p
      id={id}
      className={`text-xs ${length > MAX_CAPTION_LENGTH ? "font-semibold text-rose-tint-text" : "text-text-muted"}`}
    >
      {length} / {MAX_CAPTION_LENGTH}
    </p>
  );
}
