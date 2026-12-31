"use client";

import { useEffect, useEffectEvent, useRef, type MouseEvent, type RefObject } from "react";
import type { AnswerDetails } from "./load-rack";
import { sourcesFor, stepFrom, tapSide } from "./player";
import type { RackAnswer } from "./rack";
import type { StoryAudio } from "./story-audio";

type Side = "back" | "next";

// Moving between the stories: `press` and `tap` go on the story, `arrow` on
// the arrows either side of its cover, and on a computer the arrow keys work
// too. After the last answer it's `onRack`. While you're typing a comment, a
// tap (the arrows' too) only puts the keyboard away.
export function useStorySteps({
  root,
  queue,
  index,
  details,
  audio,
  onIndex,
  onRack,
}: {
  root: RefObject<HTMLElement | null>; // the stories
  queue: RackAnswer[];
  index: number;
  details: Record<string, AnswerDetails>;
  audio: StoryAudio;
  onIndex: (index: number) => void;
  onRack: () => void;
}) {
  // Whether you were typing when the story was pressed (by the time the tap
  // arrives, the press has already taken the focus away).
  const typingAtPress = useRef(false);

  // Moving on starts the next preview from the tap itself (see
  // story-audio.ts). Going back to the rack takes the stories away, so if
  // the focus was in them (on the last arrow, say), it moves to the
  // pop-out's heading rather than off the page.
  function step(side: Side) {
    const next = stepFrom(index, queue.length, side);
    if (next === "rack") {
      if (root.current?.contains(document.activeElement)) {
        root.current.closest("[data-mix-popout]")?.querySelector<HTMLElement>("h2[tabindex]")?.focus();
      }
      onRack();
      return;
    }
    audio.start(sourcesFor(queue[next], details));
    onIndex(next);
  }

  // Desktop: the arrow keys move between answers (not while typing).
  const onArrowKey = useEffectEvent(step);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (event.key === "ArrowRight") onArrowKey("next");
      else if (event.key === "ArrowLeft") onArrowKey("back");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function press() {
    typingAtPress.current = isTyping(document.activeElement);
  }

  // The arrows' own clicks arrive before the story's (below), which then
  // clears the press. "Previous answer" does nothing on the first answer.
  function arrow(side: Side) {
    if (typingAtPress.current) stopTyping();
    else if (side === "next" || index > 0) step(side);
  }

  // Taps on the story's buttons and links don't move it.
  function tap(event: MouseEvent<HTMLElement>) {
    const wasTyping = typingAtPress.current;
    typingAtPress.current = false;
    if ((event.target as HTMLElement).closest("button, a")) return;
    if (wasTyping) {
      stopTyping();
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    step(tapSide(event.clientX, box.left, box.width));
  }

  return { press, tap, arrow };
}

function stopTyping() {
  const field = document.activeElement;
  if (isTyping(field)) (field as HTMLElement).blur();
}

function isTyping(element: Element | null): boolean {
  return element instanceof HTMLElement && element.matches("input, textarea, [contenteditable]");
}
