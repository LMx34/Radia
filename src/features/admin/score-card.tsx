import Link from "next/link";
import { describeCount, describeMs } from "./format";
import type { LatencyRating } from "./latency";
import { failureRate } from "./performance";
import { RatingBadge } from "./rating";

// A latency KPI card: one key action's p95 against its target, with its
// rating, a bullet bar (the p95 as a bar, the target as a tick), and how
// many timings it's based on. Tapping it goes to that action's details.
export function LatencyScoreCard({
  title,
  href,
  p95,
  targetMs,
  rating,
  samples,
  failures,
}: {
  title: string;
  href: string;
  p95: number | null;
  targetMs: number;
  rating: LatencyRating;
  samples: number;
  failures: number;
}) {
  const scale = Math.max(targetMs, p95 ?? 0) * 1.25;
  const rate = failureRate(samples, failures);

  return (
    <Link
      href={href}
      className="group flex flex-col rounded-lg border border-admin-border bg-admin-card p-4 shadow-[0_1px_2px_rgb(0_0_0/0.3)] transition hover:border-admin-axis hover:bg-admin-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-admin-accent"
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-admin-text-2 group-hover:text-admin-text">{title}</h3>
        <RatingBadge rating={rating} />
      </div>
      <p className="mt-1.5 text-[30px] leading-tight font-semibold">
        {describeMs(p95)}
        <span className="ml-1.5 text-sm font-normal text-admin-text-2">p95</span>
      </p>
      <p className="text-xs text-admin-text-2">Target {describeMs(targetMs)}</p>

      {/* The bullet bar. */}
      <div
        className="relative mt-3 h-2.5 rounded-full bg-admin-series-1/15"
        role="img"
        aria-label={`p95 ${describeMs(p95)} against a target of ${describeMs(targetMs)}`}
      >
        {p95 !== null && (
          <div className="absolute inset-y-0 left-0 rounded-full bg-admin-series-1" style={{ width: `${(p95 / scale) * 100}%` }} />
        )}
        <div
          aria-hidden="true"
          className="absolute -inset-y-1 w-0.5 rounded-full bg-admin-text"
          style={{ left: `calc(${(targetMs / scale) * 100}% - 1px)` }}
        />
      </div>

      <p className="mt-3 text-xs text-admin-text-2">
        {describeCount(samples)} {samples === 1 ? "timing" : "timings"}
        {rate !== null && <> · {rate}% failed</>}
      </p>
    </Link>
  );
}
