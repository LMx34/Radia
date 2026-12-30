import { describeCount, describeRevealDay } from "./format";
import { pickPercent } from "./overview";
import type { CohortRow } from "./retention";
import { TABLE, TD, TH } from "./ui";

// The strongest a cell's blue gets (at 100%), so the figure on it stays easy
// to read (over 5:1).
const STRONGEST = 55;

// The join week stays in view while the weeks scroll sideways under it.
const JOIN_WEEK = "sticky left-0 z-10 bg-admin-card text-left whitespace-nowrap";

// One row per join week, newest first: how many accounts joined, then the
// share of them who picked in week 1 (their first reveal), week 2 and so on.
// Higher shares are a stronger blue. Weeks still to come are blank.
export function CohortTable({ cohorts }: { cohorts: CohortRow[] }) {
  if (cohorts.length === 0) return <p className="py-6 text-center text-sm text-admin-text-2">No join weeks yet</p>;
  const weeks = Array.from({ length: Math.max(...cohorts.map((cohort) => cohort.picked.length)) }, (_, index) => index);

  return (
    <div
      role="region"
      aria-label="Picks by join week, scrolls sideways"
      tabIndex={0}
      className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-admin-accent"
    >
      <table className={TABLE}>
        <thead>
          <tr>
            <th scope="col" className={`${TH} ${JOIN_WEEK}`}>First reveal</th>
            <th scope="col" className={TH}>Accounts</th>
            {weeks.map((week) => (
              <th key={week} scope="col" className={`${TH} whitespace-nowrap`}>Week {week + 1}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cohorts.map((cohort) => (
            <tr key={cohort.firstRevealAt}>
              <th scope="row" className={`${TD} ${JOIN_WEEK} font-semibold`}>{describeRevealDay(cohort.firstRevealAt)}</th>
              <td className={TD}>{describeCount(cohort.accounts)}</td>
              {weeks.map((week) => {
                const picked = cohort.picked[week];
                if (picked === undefined) return <td key={week} className={TD} />;
                const strength = ((picked / cohort.accounts) * STRONGEST).toFixed(1);
                return (
                  <td
                    key={week}
                    className={TD}
                    style={{ backgroundColor: `color-mix(in srgb, var(--color-admin-series-1) ${strength}%, transparent)` }}
                  >
                    {pickPercent(picked, cohort.accounts)}%
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
