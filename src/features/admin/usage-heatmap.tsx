"use client";

import type { UsageHeatmap } from "./data";

// What the heatmap is showing (also the dropdown's option values).
export type HeatmapView = "visits" | "picks" | "mix";

// Stub for /feature usage-heatmap: replaced by the implementation.
export function UsageHeatmapPanel(props: { heatmap: UsageHeatmap; period: string; initialView?: HeatmapView }) {
  void props;
  return null;
}
