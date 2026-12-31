import "server-only";
import { LATENCY_TARGETS_MS } from "@/config";
import type { TimingKind } from "@/features/analytics/timings";
import { createClient } from "@/lib/supabase/server";
import { brisbaneDay, shiftDay, startOfDay } from "../dates";
import { rateLatency, type LatencyRating } from "../latency";
import { PERFORMANCE_AREAS, type PerformanceArea, type PerformancePeriod } from "../performance";
import { loadRows } from "./call";

export type TimingFigures = {
  samples: number;
  failures: number;
  p50: number | null;
  p90: number | null;
  p95: number | null;
  p99: number | null;
};

export type AreaFigures = {
  area: PerformanceArea;
  targetMs: number;
  rating: LatencyRating;
  key: TimingFigures;
  server: TimingFigures | null;
  extras: { kind: TimingKind; figures: TimingFigures }[];
  daily: { day: string; p50: number | null; p95: number | null; samples: number }[];
  breakdown: ({ detail: string | null } & TimingFigures)[] | null;
};

export type Performance = { period: PerformancePeriod; from: string; to: string; areas: AreaFigures[] };

const NO_TIMINGS: TimingFigures = { samples: 0, failures: 0, p50: null, p90: null, p95: null, p99: null };

// A row of percentiles as figures, or zeros for a kind with no row.
// Percentiles may be null (no successful timings), whatever the generated
// types say.
export function timingFigures(
  row: { samples: number; failures: number; p50: number; p90: number; p95: number; p99: number } | undefined,
): TimingFigures {
  if (!row) return NO_TIMINGS;
  const orNull = (value: number | null | undefined) => (typeof value === "number" ? value : null);
  return {
    samples: row.samples,
    failures: row.failures,
    p50: orNull(row.p50),
    p90: orNull(row.p90),
    p95: orNull(row.p95),
    p99: orNull(row.p99),
  };
}

// Everything the Performance page shows, for the last `period` Brisbane days
// (today included).
export async function loadPerformance(period: PerformancePeriod): Promise<Performance> {
  const db = await createClient();
  const to = brisbaneDay(Date.now());
  const from = shiftDay(to, 1 - period);
  const since = new Date(startOfDay(from)).toISOString();

  const [summary, parts] = await Promise.all([
    loadRows(db, "the timing summary", "admin_timing_summary", { p_since: since }),
    Promise.all(
      PERFORMANCE_AREAS.map(async (area) => {
        const [daily, breakdown] = await Promise.all([
          loadRows(db, "daily timings", "admin_timing_daily", { p_kind: area.kind, p_from: from, p_to: to }),
          area.breakdownKind
            ? loadRows(db, "the timing breakdown", "admin_timing_breakdown", { p_kind: area.breakdownKind, p_since: since })
            : null,
        ]);
        return { area, daily, breakdown };
      }),
    ),
  ]);

  const byKind = new Map(summary.map((row) => [row.kind, row]));
  const figuresOf = (kind: TimingKind) => timingFigures(byKind.get(kind));
  const areas = parts.map(({ area, daily, breakdown }): AreaFigures => {
    const key = figuresOf(area.kind);
    const targetMs = LATENCY_TARGETS_MS[area.kind as keyof typeof LATENCY_TARGETS_MS];
    return {
      area,
      targetMs,
      rating: rateLatency(key, targetMs),
      key,
      server: area.serverKind ? figuresOf(area.serverKind) : null,
      extras: (area.extraKinds ?? []).map((kind) => ({ kind, figures: figuresOf(kind) })),
      daily: daily.map((row) => {
        const { p50, p95, samples } = timingFigures(row);
        return { day: row.day, p50, p95, samples };
      }),
      breakdown: breakdown?.map((row) => ({ detail: (row.detail as string | null) ?? null, ...timingFigures(row) })) ?? null,
    };
  });

  return { period, from, to, areas };
}
