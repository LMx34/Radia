"use client";

import { useActionState, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/buttons";
import { ExplicitBadge } from "@/components/explicit-badge";
import { Cover } from "@/features/pick/search";
import type { Row } from "@/lib/db/types";
import { keepShowing, scrollToShow } from "@/lib/keyboard";
import { isExplicitPick } from "@/lib/music/schema";
import { saveMixCaption, type MixFormState } from "./actions";
import { CaptionField } from "./caption-field";
import { RACK_SOON } from "./messages";
import { Notice } from "./notice";
import { PanelScroll } from "./panel-scroll";
import { MIX_LABEL } from "./prompt-card";

// You've answered (open or closed): your song, which can't change, in full
// (title and artist wrap rather than being cut off), and your caption, which
// you can add or edit at any time. `rack` comes first; without one, a line
// says everyone's answers will show here soon. `notice` says why an answer
// just sent wasn't saved (you'd already answered).
export function YourAnswer({
  answer,
  notice,
  rack,
}: {
  answer: Row<"mix_answers">;
  notice?: string;
  rack?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <PanelScroll keepOpen={editing}>
      <Notice text={notice} />
      {rack}
      <p className={`mt-6 ${MIX_LABEL}`}>Your answer</p>
      <div data-part="your-answer" className="mt-2 flex items-center gap-3 rounded-[14px] bg-mix-card p-2">
        <Cover
          src={answer.album_art_url}
          size={56}
          alt={`Album cover for ${answer.album_name}`}
          className="size-14 rounded-[10px]"
        />
        <div className="min-w-0 flex-1">
          <p className="leading-snug font-semibold break-words">
            {answer.track_name}
            {isExplicitPick(answer) && <ExplicitBadge className="ml-1.5 align-[-0.125em]" />}
          </p>
          <p className="text-sm break-words text-text-muted">{answer.artist_name}</p>
        </div>
      </div>

      {editing ? (
        <CaptionEditor answer={answer} onDone={() => setEditing(false)} />
      ) : (
        <>
          {answer.caption && <p className="mt-3 px-1 text-sm break-words text-text-2">{answer.caption}</p>}
          <button type="button" onClick={() => setEditing(true)} className={`mt-3 w-full ${SECONDARY_BUTTON}`}>
            {answer.caption ? "Edit caption" : "Add caption"}
          </button>
        </>
      )}

      {!rack && <p className="mt-8 text-center text-sm text-text-muted">{RACK_SOON}</p>}
    </PanelScroll>
  );
}

// The caption box, in place: Save caption (empty removes it) or Cancel. It
// sits under the rack, so as the phone's keyboard comes up and the part it
// scrolls in shrinks, it's kept in view with its buttons (Lewis, 31 December
// 2026: the keyboard covered it).
function CaptionEditor({ answer, onDone }: { answer: Row<"mix_answers">; onDone: () => void }) {
  const [caption, setCaption] = useState(answer.caption ?? "");
  const [state, formAction, pending] = useActionState<MixFormState, FormData>(async (previous, formData) => {
    const result = await saveMixCaption(previous, formData);
    if (result.saved) onDone();
    return result;
  }, {});

  const formRef = useRef<HTMLFormElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  // As part of the tap that opened it, as an iPhone only brings up the
  // keyboard then.
  useLayoutEffect(() => {
    const form = formRef.current;
    const box = boxRef.current;
    const scroller = form?.closest<HTMLElement>("[data-pull-scroll]");
    if (!form || !box || !scroller) return;
    box.focus({ preventScroll: true });
    return keepShowing(scroller, () => {
      if (form.contains(document.activeElement)) scrollToShow(scroller, form, box);
    });
  }, []);

  return (
    <form ref={formRef} action={formAction} className="mt-3 flex flex-col gap-1.5">
      <input type="hidden" name="answerId" value={answer.id} />
      <CaptionField
        ref={boxRef}
        id="mix-caption-edit"
        rows={3}
        caption={caption}
        onCaption={setCaption}
        error={state.error}
      />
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
