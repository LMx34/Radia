"use client";

import { useEffect, useState } from "react";
import { PlaySymbol, playLabel, ProgressRing } from "@/features/previews/play-symbol";
import { PreviewPlayer, progressOf, type PreviewStatus } from "@/features/previews/player";

export { previewProvider, songPreviewSources } from "@/features/previews/sources";

const SIZES = {
  lg: { button: "size-13", icon: "size-6" }, // on an album cover
  sm: { button: "size-11", icon: "size-5" }, // beside a song, e.g. on Home
};

// A round lilac play/pause button for a song's 30-second preview. A dark ring
// inside its edge fills up as the preview plays. Nothing downloads until someone taps it.
//
// `sources` are the addresses to try, in order (Apple's preview, then Deezer's
// through /api/previews/deezer/…; see previewSourcesForPick). How it plays
// them is in src/features/previews/player.ts.
export function PreviewButton({
  sources,
  song,
  size = "lg",
  className = "",
  pickId,
}: {
  sources: string[];
  // The post's pick, so a fresh play also counts as a listen of it (its
  // listen count). Home's own upcoming pick has none.
  pickId?: string;
  song: string; // e.g. "Wonderwall by Oasis", for screen readers
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const [status, setStatus] = useState<PreviewStatus>("stopped");
  const [progress, setProgress] = useState(0); // 0 to 1
  const [player] = useState(() => new PreviewPlayer(setStatus, sources));
  const { attach } = player;

  // The page refreshed with a different song: stop, and start again from its
  // first address.
  useEffect(() => player.setSources(sources), [player, sources]);

  const { button, icon } = SIZES[size];

  // The outer box takes `className` (e.g. to sit in a cover's corner); the
  // button inside stays "relative" so its progress ring lines up.
  return (
    <span className={`inline-flex shrink-0 ${className}`}>
      <audio
        ref={attach}
        preload="none"
        onEnded={() => setProgress(0)}
        onTimeUpdate={(event) => setProgress(progressOf(event.currentTarget))}
      />
      <button
        type="button"
        onClick={() => player.toggle(pickId)}
        aria-label={playLabel(status, song)}
        className={`relative grid place-items-center rounded-full bg-lilac text-on-lilac shadow-lg shadow-black/40 transition hover:bg-lilac-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac ${button}`}
      >
        <ProgressRing progress={progress} width={6} track />
        <PlaySymbol status={status} className={icon} />
      </button>
    </span>
  );
}
