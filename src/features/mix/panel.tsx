"use client";

import { useActionState, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { recordMixOpen } from "@/features/analytics/mix-events";
import { useNow } from "@/features/reveal/clock";
import { submitMixAnswer, type MixFormState } from "./actions";
import { Answering } from "./answering";
import { useMixBack } from "./back";
import type { LoadedMix } from "./load";
import type { AnswerDetails, LoadedRack } from "./load-rack";
import { ALREADY_ANSWERED, MIX_CLOSED, RACK_SOON } from "./messages";
import { Notice } from "./notice";
import { PANEL, PanelScroll } from "./panel-scroll";
import { sourcesFor } from "./player";
import { PlayerView } from "./player-view";
import { PromptCard } from "./prompt-card";
import { buildRack, playQueue, playQueueAt, type RackAnswer } from "./rack";
import { RackSection, RackUnloaded } from "./rack-view";
import { noteSeen } from "./seen";
import { mixState } from "./state";
import { useStoryAudio, useStoryAudioElement } from "./story-audio";
import { mixView } from "./view";
import { markMixViewed } from "./view-actions";
import { YourAnswer } from "./your-answer";

type Ready = Extract<LoadedMix, { status: "ready" }>;

// The panel fills the pop-out under its top bar: the pinned prompt (which
// never scrolls), then a scrolling part (PanelScroll), and, while answering,
// the caption and Submit pinned at the bottom. On a phone, while you search,
// the prompt and the caption and Submit step aside to make room for the
// results above the keyboard (see use-search-room.ts).

// Everything in the Midweek Mix pop-out under its top bar, for the mix as
// loaded (loadMix). Which view it shows is named by data-view:
// - "error": it couldn't be loaded (close it and try again);
// - "empty": no prompt has opened yet;
// - otherwise the prompt is pinned at the top (stepping aside while you
//   search on a phone), and mixView decides between
//   "answer", "answered" and "missed" from your answer and the clock, which
//   starts at the server's (mix.now) and keeps ticking, so the view changes
//   by itself when the mix closes. In "answer" (the rack, with a blank CD
//   first), tapping the blank CD opens the song search: "answering".
//
// `rack` is everyone's answers (loadRack); without it, "answered" and
// "missed" keep a line saying they're coming. `details` is what the player
// needs about each answer (caption, previews, Spotify link). `person` (a
// user ID, from /mix?person=…, as the Feed's story bar links) opens the
// stories at that person's answer straight away, if it can be seen; back
// from there is the rack. `add` (/mix?add=1, from the bar's "Your mix") opens
// at the song search, while it's open and you haven't answered.
export function MixPanel({
  mix,
  rack,
  details = {},
  person = null,
  add = false,
}: {
  mix: LoadedMix;
  rack?: LoadedRack;
  details?: Record<string, AnswerDetails>;
  person?: string | null;
  add?: boolean;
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
        <PanelScroll>
          <p className="px-4 pt-10 text-center text-balance text-text-2">
            Couldn’t load the Midweek Mix. Close it and try again.
          </p>
        </PanelScroll>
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
        <PanelScroll className="flex flex-col justify-center justify-center-safe">
          <p className="rounded-[18px] bg-mix-card p-4 text-center text-[19px] leading-snug font-semibold text-balance">
            The first Midweek Mix drops on Tuesday
          </p>
        </PanelScroll>
      </div>
    );
  }
  return <ReadyPanel mix={mix} rack={rack} details={details} person={person} add={add} />;
}

// What the pop-out is showing: the rack, the stories at one of its answers
// (its comments are underneath), or the song search (only in "answer").
type Mode = { kind: "rack" } | { kind: "answering" } | { kind: "player"; queue: RackAnswer[]; index: number };

function ReadyPanel({
  mix,
  rack,
  details,
  person,
  add,
}: {
  mix: Ready;
  rack?: LoadedRack;
  details: Record<string, AnswerDetails>;
  person: string | null;
  add: boolean;
}) {
  const now = useNow(mix.now);
  const view = mixView(mix.prompt, mix.answer !== null, now);
  const ready = rack?.status === "ready" ? rack : null;
  // Submit's result is kept here, above the views: when the database refuses
  // an answer because the mix has closed or you'd already answered, the page
  // refreshes into "missed" or "answered" at the same moment, and the message
  // has to outlive the answering view to be seen. Only those two carry over
  // to "missed" and "answered"; while it's still open, any message shows in
  // the song search and on the rack.
  const [submitted, submit, submitting] = useActionState<MixFormState, FormData>(submitMixAnswer, {});

  // Opened at someone's answer (`person`): the stories start there, with
  // that answer's preview.
  const [opening] = useState(() => {
    const at = person && ready ? playQueueAt(buildRack(ready.answers), person) : null;
    if (!at) return null;
    const mode: Mode = { kind: "player", queue: at.queue, index: at.start };
    return { mode, sources: sourcesFor(at.queue[at.start], details) };
  });
  const [mode, setMode] = useState<Mode>(opening?.mode ?? { kind: add && view === "answer" ? "answering" : "rack" });
  // Choosing your song. Once opened, the search stays (hidden) behind the
  // rack and the stories, so a song, caption or search you've started is
  // still there when you come back to it.
  const answering = view === "answer" && mode.kind === "answering";
  const [begun, setBegun] = useState(answering);
  const [drafted, setDrafted] = useState(false);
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

  // Tapping a CD opens the stories at it, starting its preview from this
  // very tap (see story-audio.ts).
  function openPlayer(cd: string) {
    const { queue, start } = playQueue(cds, cd);
    if (queue.length === 0) return;
    audio.start(sourcesFor(queue[start], details));
    setDealt(true);
    setMode({ kind: "player", queue, index: start });
  }

  // The blank CD: the song search.
  function openSearch() {
    setDealt(true);
    setBegun(true);
    setMode({ kind: "answering" });
  }

  const stage = ready && mode.kind === "player" ? mode : null;
  const open = mixState(mix.prompt, now) === "open";

  // In the stories and the song search, the pop-out's back arrow (and Esc)
  // steps back to the rack rather than closing the pop-out.
  const { stop } = audio;
  const toRack = useCallback(() => {
    stop();
    setMode({ kind: "rack" });
    return true;
  }, [stop]);
  useMixBack(stage || answering ? toRack : null);
  // Whenever the stories go away (back to the rack, or a refresh that
  // couldn't load the answers), so does their sound.
  const inStories = stage !== null;
  useEffect(() => {
    if (!inStories) stop();
  }, [inStories, stop]);

  const rackOrError = rack && (
    <RackOrError
      rack={rack}
      cds={cds}
      answers={answers}
      open={open}
      deal={!dealt}
      onOpen={openPlayer}
      onAdd={view === "answer" ? openSearch : undefined}
    />
  );

  return (
    // While there's an answer started, swiping down closes the pop-out from
    // nowhere but the top bar, so it isn't thrown away (see popout.tsx).
    <div
      data-view={answering ? "answering" : view}
      data-keep-open={view === "answer" && drafted ? "" : undefined}
      className={PANEL}
    >
      {/* The search pins its own, as it steps aside while you search. */}
      {stage || answering ? null : <PromptCard prompt={mix.prompt} now={now} />}
      {view === "answer" && begun && (
        <Answering
          prompt={mix.prompt}
          now={now}
          showing={answering}
          onDraft={setDrafted}
          error={submitted.error}
          submit={submit}
          submitting={submitting}
        />
      )}
      {answering ? null : stage && ready ? (
        <PlayerView
          queue={stage.queue}
          index={stage.index}
          details={details}
          comments={ready.comments}
          likes={ready.likes}
          you={ready.you}
          prompt={mix.prompt}
          now={now}
          audio={audio}
          onIndex={(index) => setMode({ ...stage, index })}
          onRack={toRack}
          onShown={shown}
        />
      ) : view === "answered" && mix.answer ? (
        <YourAnswer
          answer={mix.answer}
          notice={submitted.error === ALREADY_ANSWERED ? submitted.error : undefined}
          rack={rackOrError}
        />
      ) : view === "answer" ? (
        // The keys start the scrolling part afresh when the mix closes while
        // it's on screen.
        <PanelScroll key="answer">
          {/* In case you came back here while it was still being saved. */}
          <Notice text={submitted.error} />
          {rackOrError}
        </PanelScroll>
      ) : (
        <PanelScroll key="missed">
          <Notice text={submitted.error === MIX_CLOSED ? submitted.error : undefined} />
          <p className="mt-8 text-center text-[17px] font-semibold">You missed this one.</p>
          {rackOrError ?? <p className="mt-2 text-center text-sm text-text-muted">{RACK_SOON}</p>}
        </PanelScroll>
      )}
    </div>
  );
}

// The rack, or a line saying it couldn't be loaded.
function RackOrError({
  rack,
  cds,
  answers,
  open,
  deal,
  onOpen,
  onAdd,
}: {
  rack: LoadedRack;
  cds: ReturnType<typeof buildRack>;
  answers: RackAnswer[];
  open: boolean;
  deal: boolean;
  onOpen: (key: string) => void;
  onAdd?: () => void; // there's a blank CD, which opens the song search
}) {
  if (rack.status === "error") return <RackUnloaded onAdd={onAdd} />;
  return <RackSection cds={cds} answers={answers} open={open} deal={deal} onOpen={onOpen} onAdd={onAdd} />;
}
