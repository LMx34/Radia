// Stub for /feature admin-centre-performance: replaced by the implementation.
import type { TimingKind } from "@/features/analytics/timings";

export type PerformancePeriod = 7 | 30 | 90;

// Stub for /feature admin-centre-performance: replaced by the implementation.
export function parsePerformancePeriod(value: string | string[] | undefined): PerformancePeriod {
  void value;
  return undefined as unknown as PerformancePeriod;
}

// Stub for /feature admin-centre-performance: replaced by the implementation.
export function failureRate(samples: number, failures: number): number | null {
  void samples;
  void failures;
  return undefined as unknown as number | null;
}

// Stub for /feature admin-centre-performance: replaced by the implementation.
export function linePath(values: readonly (number | null)[], top: number, width: number, height: number): string {
  void values;
  void top;
  void width;
  void height;
  return undefined as unknown as string;
}

// Stub for /feature admin-centre-performance: replaced by the implementation.
export const PERFORMANCE_AREAS: readonly {
  id: string;
  title: string;
  kind: TimingKind;
  serverKind?: TimingKind;
  extraKinds?: readonly TimingKind[];
  breakdownKind?: TimingKind;
}[] = [];
