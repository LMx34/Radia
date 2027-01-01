import "server-only";
import type { ActivityRange } from "./range";

export type GoldenRecords = {
  weeks: { revealAt: number; count: number; outOf: number }[];
  daily: { day: string; goldenRecords: number }[];
  thisMonth: number;
  lastMonth: number;
};

// Stub for /feature golden-record: replaced by the implementation.
export async function loadGoldenRecords(range: ActivityRange): Promise<GoldenRecords> {
  void range;
  return { weeks: [], daily: [], thisMonth: 0, lastMonth: 0 };
}
