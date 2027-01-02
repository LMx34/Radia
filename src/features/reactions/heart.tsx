import { useId } from "react";
import { SantaHeart } from "@/features/festive/santa";
import { HEART } from "./heart-shape";

// A small sparkle in the dip at the top of the heart (New Year only).
const SPARKLE = "M12 0.4L12.7 2.6L14.9 3.3L12.7 4L12 6.2L11.3 4L9.1 3.3L11.3 2.6Z";

// The heart in a like button: an outline until you like it, then filled with
// rose, popping each time you like it here (`pops` counts those). `idle` is
// how it's coloured before you like it. With `festive` (posts only), a liked
// heart holds a red Santa at Christmas, and at New Year it's champagne gold
// with a sparkle twinkling above it.
export function HeartIcon({
  liked,
  pops,
  idle = "text-text hover:text-lilac-hover",
  festive = false,
  size = "size-6",
  className = "",
}: {
  liked: boolean;
  pops: number;
  idle?: string;
  festive?: boolean;
  size?: string;
  className?: string;
}) {
  const santaClip = useId();
  const colour = liked ? `text-rose ${festive ? "new-year:text-champagne" : ""}` : idle;
  const dressed = festive && liked;
  return (
    <svg
      key={liked ? `on-${pops}` : "off"}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`${size} ${className} ${colour} ${liked && pops > 0 ? "motion-safe:animate-heart-pop" : ""}`}
    >
      <path
        d={HEART}
        fill={liked ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth={liked ? 0 : 1.8}
        strokeLinejoin="round"
        className={dressed ? "christmas:hidden" : undefined}
      />
      {dressed && <SantaHeart heart={HEART} clipId={santaClip} className="hidden christmas:inline" />}
      {dressed && (
        <path
          d={SPARKLE}
          fill="currentColor"
          className="hidden origin-center motion-safe:animate-twinkle new-year:inline"
        />
      )}
    </svg>
  );
}
