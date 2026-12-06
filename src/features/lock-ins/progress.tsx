import { colourOf } from "@/features/people/groups";

// At the top of a group's page: "7/12 locked in" (members who've picked a
// song for the upcoming reveal, out of everyone), with a slim bar in the
// group's colour underneath.
export function LockInProgress({
  lockedIn,
  members,
  colour,
}: {
  lockedIn: number;
  members: number;
  colour: string;
}) {
  const share = members > 0 ? Math.round((lockedIn / members) * 100) : 0;
  return (
    <div data-lock-ins={`${lockedIn}/${members}`} className="mt-4">
      <p className="text-sm">
        <span className="font-semibold text-text tabular-nums">
          {lockedIn}/{members}
        </span>{" "}
        <span className="text-text-muted">locked in</span>
      </p>
      <div
        role="progressbar"
        aria-label="Members locked in"
        aria-valuemin={0}
        aria-valuemax={members}
        aria-valuenow={lockedIn}
        aria-valuetext={`${lockedIn} of ${members} locked in`}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-lilac/15"
      >
        <div
          data-lock-ins-bar
          className="h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500"
          style={{ width: `${share}%`, backgroundColor: colourOf(colour) }}
        />
      </div>
    </div>
  );
}
