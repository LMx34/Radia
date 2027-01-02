import { describeCount } from "@/features/admin/format";
import { NOTHING, orNothing, percentOf } from "@/features/admin/numbers";
import { describeChange } from "@/features/admin/overview";
import { KpiCard } from "@/features/admin/ui";
import type { Compared, ReportFigures, ReportShare } from "./shape";

// A weekly report's six main figures, each with the week before's. "–" where
// there's nothing to measure, or to compare with.
export function HeadlineFigures({ figures: { picked, pickedAgain, dailyActive, visits, plays, accounts, newAccounts } }: { figures: ReportFigures["headline"] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <ShareCard label="Picked a song" share={picked} who="people" />
      <ShareCard label="Picked again" share={pickedAgain} who="who picked the week before" />
      <CountCard label="People a day, on average" count={dailyActive} />
      <CountCard label="Visits" count={visits} />
      <CountCard label="Songs played" count={plays} />
      <CountCard label="Accounts" count={accounts} more={`New: ${orNothing(newAccounts.now, describeCount)} (the week before: ${orNothing(newAccounts.before, describeCount)})`} />
    </div>
  );
}

const WEEK_BEFORE = "on the week before";

function CountCard({ label, count: { now, before }, more }: { label: string; count: Compared<number>; more?: string }) {
  const change = now === null || before === null ? undefined : { ...describeChange(Math.round((now - before) * 10) / 10), against: WEEK_BEFORE };
  return (
    <KpiCard label={label} value={orNothing(now, describeCount)} change={change} detail={`The week before: ${orNothing(before, describeCount)}`}>
      {more && <p className="mt-0.5 pb-3 text-xs text-admin-text-2">{more}</p>}
    </KpiCard>
  );
}

function ShareCard({ label, share: { now, before }, who }: { label: string; share: Compared<ReportShare>; who: string }) {
  const percent = (share: ReportShare | null) => share && percentOf(share.count, share.outOf);
  const [latest, earlier] = [percent(now), percent(before)];
  const change = latest === null || earlier === null ? undefined : { ...describeChange(latest - earlier, " points"), against: WEEK_BEFORE };
  return (
    <KpiCard
      label={label}
      value={latest === null ? NOTHING : `${latest}%`}
      change={change}
      detail={`The week before: ${before ? `${earlier}% (${describeShare(before)})` : NOTHING}`}
    >
      {now && <p className="mt-0.5 pb-3 text-xs text-admin-text-2">{`${describeShare(now)} ${who}`}</p>}
    </KpiCard>
  );
}

const describeShare = ({ count, outOf }: ReportShare) => `${describeCount(count)} of ${describeCount(outOf)}`;
