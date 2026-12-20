import type { Row } from "@/lib/db/types";
import { closedLabel, deadlineLabel } from "./closes";
import { TORN_TAPE } from "./tape";

// Small caps labels on the Midweek Mix's own screens: Radia's CAPS_LABEL
// (src/components/buttons.ts) in the mix's label colour.
export const MIX_LABEL = "text-[11px] font-semibold tracking-[1px] text-mix-label uppercase";

// This week's prompt on its card, the same card everywhere in the pop-out,
// always in full (never cut off).
// - Pinned at the top of the rack and of answering: taped up like a note in
//   a mixtape case, with the deadline under the prompt. Swiping down on it
//   closes the pop-out (data-drag-handle, unless there's a song or caption
//   to keep: see swipeClosesFrom in popout.tsx), so it doesn't scroll or pan.
// - `inStory`: the first thing in each story (Lewis, 15 December 2026, in
//   place of the strip of masking tape that cut long prompts off). It
//   scrolls with the story, and is smaller, with no tape or deadline, as
//   the cover is what the story is about.
export function PromptCard({ prompt, now, inStory = false }: { prompt: Row<"mix_prompts">; now: number; inStory?: boolean }) {
  if (inStory) {
    return (
      <section data-part="prompt" className="shrink-0 rounded-[18px] bg-mix-card px-4 py-3.5">
        <p className={MIX_LABEL}>This week’s prompt</p>
        <p className="mt-1 text-[17px] leading-tight font-semibold text-balance break-words">{prompt.prompt}</p>
      </section>
    );
  }
  const deadline = deadlineLabel(prompt.closes_at, now);
  return (
    <section
      data-part="prompt"
      data-drag-handle
      className="relative mx-4 mb-1 shrink-0 touch-none rounded-[18px] bg-mix-card p-4 select-none"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-1.5 right-6 h-4 w-14 rotate-[4deg] bg-tape shadow-sm shadow-black/30"
        style={{ clipPath: TORN_TAPE, backgroundImage: "linear-gradient(180deg, rgb(255 255 255 / 0.2), transparent 55%)" }}
      />
      <p className={MIX_LABEL}>This week’s prompt</p>
      <p className="mt-1.5 text-[21px] leading-tight font-semibold text-balance break-words">{prompt.prompt}</p>
      {deadline === null ? (
        <p className="mt-2 text-sm text-text-muted">{closedLabel()}</p>
      ) : (
        // While it's open, the deadline stands out in the mix's accent, with
        // a clock (Lewis, 15 December 2026). It's the only place the
        // deadline is shown.
        <p data-part="deadline" className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-mix-accent">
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
