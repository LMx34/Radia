import type { LookupFailure } from "@/lib/music/service";

// Stub for /feature spotify-search: replaced by the implementation.
export type SpotifyLookupRow = {
  day: string;
  action: "search" | "save";
  source: "user" | "app";
  outcome: "ok" | LookupFailure;
  lookups: number;
};

// Stub for /feature spotify-search: replaced by the implementation.
export function userShare(rows: SpotifyLookupRow[], action: "search" | "save"): number | null {
  void rows;
  void action;
  return null;
}

// Stub for /feature spotify-search: replaced by the implementation.
export function dailyShare(rows: SpotifyLookupRow[], action: "search" | "save"): { day: string; user: number; app: number }[] {
  void rows;
  void action;
  return [];
}

// Stub for /feature spotify-search: replaced by the implementation.
export function failuresByReason(
  rows: SpotifyLookupRow[],
): { day: string; action: "search" | "save"; reason: LookupFailure; lookups: number }[] {
  void rows;
  return [];
}

// Stub for /feature spotify-search: replaced by the implementation.
export function sourceOf(detail: string | null): "user" | "app" {
  void detail;
  return undefined as unknown as "user" | "app";
}
