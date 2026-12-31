import type { ReactNode } from "react";
import type { Change } from "./overview";

// The admin centre's building blocks, in the style of a Power BI report:
// the page heading with its slicer, panels (titled cards for charts and
// tables), KPI cards, and the sparkline and change indicator they use.

// The look of every card.
export const CARD = "rounded-lg border border-admin-border bg-admin-card";
export const RAISED_CARD = `${CARD} shadow-[0_1px_2px_rgb(0_0_0/0.3)]`;

// How a page lays out its KPI cards, and its panels under them.
export const CARD_GRID = "grid gap-4 sm:grid-cols-2 xl:grid-cols-4";
export const PANEL_GRID = "mt-4 grid gap-4 xl:grid-cols-2";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-admin-text-2">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

// A titled card. `action` sits on the right of the title (a rating, a link).
export function Panel({
  title,
  subtitle,
  action,
  id,
  className = "",
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id ? `${id}-title` : undefined}
      id={id}
      className={`scroll-mt-20 ${RAISED_CARD} p-4 ${className}`}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id={id ? `${id}-title` : undefined} className="text-[15px] font-semibold">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-admin-text-2">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function EmptyPanel({ children }: { children: ReactNode }) {
  return <div className={`${CARD} p-5 text-admin-text-2`}>{children}</div>;
}

// Shown in place of figures that couldn't be loaded: `what` is, for example,
// "the overview".
export function LoadFailed({ what }: { what: string }) {
  return <EmptyPanel>{`Couldn’t load ${what}. Please try again.`}</EmptyPanel>;
}

// A loading placeholder the size of a page's content.
export function LoadingBlock() {
  return <div className={`h-96 ${CARD} motion-safe:animate-pulse`} />;
}

// A KPI card: the label, the value large, a change against a named period in
// green or red (the arrow and words say which way, so colour is never the
// only clue), a line of detail, and an optional sparkline along the bottom.
export function KpiCard({
  label,
  value,
  unit,
  change,
  detail,
  trend,
  children,
}: {
  label: string;
  value: string;
  unit?: string;
  change?: Change;
  detail?: ReactNode;
  trend?: { values: number[]; label: string };
  children?: ReactNode;
}) {
  return (
    <section className={`flex min-h-[168px] flex-col ${RAISED_CARD}`}>
      <div className="flex-1 px-4 pt-3.5">
        <h2 className="text-[13px] font-semibold text-admin-text-2">{label}</h2>
        <p className="mt-1.5 text-[34px] leading-tight font-semibold">
          {value}
          {unit && <span className="ml-1.5 text-base font-normal text-admin-text-2">{unit}</span>}
        </p>
        {change && (
          <p className="mt-0.5 text-sm">
            <span
              className={`font-semibold ${
                change.tone === "better" ? "text-admin-up" : change.tone === "worse" ? "text-admin-down" : "text-admin-text-2"
              }`}
            >
              {change.text}
            </span>{" "}
            <span className="text-admin-text-2">{change.against}</span>
          </p>
        )}
        {detail && <p className="mt-0.5 text-xs text-admin-text-2">{detail}</p>}
        {children}
      </div>
      {trend && <Sparkline values={trend.values} label={trend.label} />}
    </section>
  );
}

// A small trend line along the bottom of a KPI card, with a soft wash under
// it and a dot on the latest value. No axes: it shows the shape, and the
// chart further down gives the numbers.
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return <div className="h-12" />;
  const most = Math.max(...values, 1);
  const width = 100;
  const height = 40;
  const points = values.map((value, index) => [
    (index / (values.length - 1)) * width,
    height - 3 - (value / most) * (height - 6),
  ]);
  const line = points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");
  const last = points[points.length - 1];

  return (
    <div className="relative mx-4 mb-3 h-12" role="img" aria-label={label}>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
        <path d={`${line} L${width} ${height} L0 ${height} Z`} className="fill-admin-series-1/10" />
        <path
          d={line}
          fill="none"
          className="stroke-admin-series-1"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {/* The latest value's dot, drawn outside the stretched drawing so it stays round. */}
      <span
        aria-hidden="true"
        className="absolute size-2 -translate-1/2 rounded-full bg-admin-series-1 ring-2 ring-admin-card"
        style={{ left: "100%", top: `${(last[1] / height) * 100}%` }}
      />
    </div>
  );
}

// A thin progress bar for a share (0–100), e.g. how many have picked.
export function Meter({ percent, label }: { percent: number; label: string }) {
  return (
    <div
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label={label}
      className="mt-3 h-2 overflow-hidden rounded-full bg-admin-series-1/20"
    >
      <div className="h-full rounded-full bg-admin-series-1" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
    </div>
  );
}

// "Show figures": the exact numbers behind a panel's charts, folded away.
export function FiguresDisclosure({ children }: { children: ReactNode }) {
  return (
    <details className="group mt-4 border-t border-admin-border pt-3">
      <summary className="flex min-h-10 w-fit cursor-pointer list-none items-center gap-1.5 rounded px-1 text-sm font-semibold text-admin-accent focus-visible:outline-2 focus-visible:outline-admin-accent [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="inline-block transition group-open:rotate-90">▸</span>
        <span className="group-open:hidden">Show figures</span>
        <span className="hidden group-open:inline">Hide figures</span>
      </summary>
      <div className="mt-2 overflow-x-auto">{children}</div>
    </details>
  );
}

// The look shared by the admin centre's tables: headings and values centred.
export const TABLE = "w-full text-center text-sm tabular-nums";
export const TH = "border-b border-admin-border px-3 py-2 text-xs font-semibold tracking-wide text-admin-text-2 uppercase";
export const TD = "border-t border-admin-border/60 px-3 py-2";

// A filter box or dropdown, in the admin centre's colours.
export const FIELD =
  "min-h-10 w-full rounded-md border border-admin-border bg-admin-card px-3 text-sm text-admin-text outline-none transition placeholder:text-admin-text-2 hover:border-admin-axis focus:border-admin-accent focus:ring-2 focus:ring-admin-accent/25";
