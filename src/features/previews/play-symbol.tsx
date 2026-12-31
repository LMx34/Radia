import type { PreviewStatus } from "./player";

// What every preview's play button has in common, whatever it looks like:
// its label, its symbol and the ring that fills up as it plays.

// `song` is e.g. "Wonderwall by Oasis".
export function playLabel(status: PreviewStatus, song: string): string {
  return status === "stopped" ? `Play a 30-second preview of ${song}` : `Pause the preview of ${song}`;
}

export function PlaySymbol({ status, className }: { status: PreviewStatus; className: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      {status === "playing" ? (
        <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
      ) : status === "loading" ? (
        <path
          d="M12 3a9 9 0 1 0 9 9"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          className="origin-center motion-safe:animate-spin"
        />
      ) : (
        <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
      )}
    </svg>
  );
}

const RADIUS = 46;
const LENGTH = 2 * Math.PI * RADIUS;

// A ring inside the button's edge (the button must be "relative"). With
// `track`, a faint full ring shows behind it.
export function ProgressRing({ progress, width, track = false }: { progress: number; width: number; track?: boolean }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className="absolute inset-0 size-full -rotate-90">
      {track && (
        <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth={width} />
      )}
      <circle
        cx="50"
        cy="50"
        r={RADIUS}
        fill="none"
        stroke="currentColor"
        strokeOpacity={progress > 0 ? 0.7 : 0}
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={LENGTH}
        strokeDashoffset={LENGTH * (1 - progress)}
        className="transition-[stroke-dashoffset] duration-300 ease-linear"
      />
    </svg>
  );
}
