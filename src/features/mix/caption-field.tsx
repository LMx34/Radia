import type { Ref } from "react";
import { CaptionCount } from "@/features/pick/caption-count";

// "Why this one? (optional)", its count, the box, and a line for why it
// wasn't saved: the same when you answer and when you edit your caption
// afterwards. Goes straight into a form, as its "caption".
export function CaptionField({
  id,
  rows,
  caption,
  onCaption,
  error,
  ref,
}: {
  id: string;
  rows: number;
  caption: string;
  onCaption: (caption: string) => void;
  error?: string;
  ref?: Ref<HTMLTextAreaElement>; // the box
}) {
  const countId = `${id}-count`;
  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-text-2">
          Why this one? <span className="font-normal text-text-muted">(optional)</span>
        </label>
        <CaptionCount id={countId} caption={caption} />
      </div>
      <textarea
        ref={ref}
        id={id}
        name="caption"
        rows={rows}
        value={caption}
        onChange={(event) => onCaption(event.target.value)}
        aria-describedby={countId}
        className="resize-none rounded-[14px] border border-line-strong bg-surface px-4 py-2.5 text-base text-text outline-none transition placeholder:text-text-muted focus:border-focus focus:ring-2 focus:ring-lilac/20"
      />
      <p aria-live="polite" className="text-sm font-medium text-rose-tint-text empty:hidden">
        {error}
      </p>
    </>
  );
}
