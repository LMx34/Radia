"use client";

import { useEffect, useRef, useState } from "react";
import { PRIMARY_BUTTON } from "@/components/buttons";
import { captionLength } from "@/features/pick/rules";
import { SongResults, SongSearchBox, useSongSearch } from "@/features/pick/search";
import type { Row } from "@/lib/db/types";
import type { SongSummary } from "@/lib/music/service";
import { CaptionField } from "./caption-field";
import { PANEL, PanelScroll } from "./panel-scroll";
import { PromptCard } from "./prompt-card";
import { useSearchRoom } from "./use-search-room";

const SEARCH_BOX = "mix-search";

// Choosing your song: the prompt (pinned at the top), the search, and (pinned
// at the bottom) the caption and Submit. Two taps: a result, then Submit.
// While it isn't `showing` it's hidden but keeps what you've started, and
// `onDraft` says whether there's anything to keep.
export function Answering({
  prompt,
  now,
  showing,
  onDraft,
  error,
  submit,
  submitting,
}: {
  prompt: Row<"mix_prompts">;
  now: number;
  showing: boolean;
  onDraft: (started: boolean) => void;
  error?: string;
  submit: (formData: FormData) => void;
  submitting: boolean;
}) {
  const [selected, setSelected] = useState<SongSummary | null>(null);
  const [caption, setCaption] = useState("");
  // A new search clears the song you'd selected.
  const search = useSongSearch({ onQueryChange: () => setSelected(null) });
  // On a phone, while you search, the rest steps aside.
  const scrollRef = useRef<HTMLDivElement>(null);
  const room = useSearchRoom({ query: search.query, chosen: selected, boxId: SEARCH_BOX, scrollRef });

  const started = selected !== null || captionLength(caption) > 0 || search.query.trim() !== "";
  useEffect(() => onDraft(started), [onDraft, started]);

  function choose(track: SongSummary) {
    setSelected(track);
    room.settle();
  }

  return (
    <div className={showing ? PANEL : "hidden"}>
      {!room.makingRoom && <PromptCard prompt={prompt} now={now} />}
      <PanelScroll ref={scrollRef} keepOpen={started}>
        <div className={room.makingRoom ? "mt-1" : "mt-5"}>
          <SongSearchBox
            search={search}
            id={SEARCH_BOX}
            label="Your answer"
            quiet={room.phone}
            onFocus={room.startSearching}
            onBlur={room.stopTyping}
          />
        </div>
        {/* Taken away while hidden, so a preview playing there stops. */}
        {showing && <SongResults search={search} onChoose={choose} selectedId={selected?.id ?? null} previews />}
      </PanelScroll>

      <form
        action={submit}
        className={`shrink-0 flex-col gap-1.5 border-t border-divider px-4 pt-3 pb-3 ${room.makingRoom ? "hidden" : "flex"}`}
      >
        <input type="hidden" name="promptId" value={prompt.id} />
        <input type="hidden" name="trackId" value={selected?.id ?? ""} />
        <CaptionField id="mix-caption" rows={2} caption={caption} onCaption={setCaption} error={error} />
        <button type="submit" disabled={!selected || submitting} className={`mt-1 ${PRIMARY_BUTTON}`}>
          {submitting ? "One moment…" : "Submit · this one’s final"}
        </button>
        <p className="text-center text-xs text-text-muted">You can still edit your caption afterwards.</p>
      </form>
    </div>
  );
}
