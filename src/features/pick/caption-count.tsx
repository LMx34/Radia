import { captionLength, MAX_CAPTION_LENGTH } from "./rules";

// "N / 150" by a caption box, turning rose past the limit. Counted the way
// the server and database count (an emoji is one), so the browser's own
// maxLength, which counts emoji as two, isn't used. Shared by the Sunday
// picker and the Midweek Mix.
export function CaptionCount({ id, caption, className = "" }: { id: string; caption: string; className?: string }) {
  const length = captionLength(caption);
  return (
    <p
      id={id}
      className={`${className} text-xs ${length > MAX_CAPTION_LENGTH ? "font-semibold text-rose-tint-text" : "text-text-muted"}`}
    >
      {length} / {MAX_CAPTION_LENGTH}
    </p>
  );
}
