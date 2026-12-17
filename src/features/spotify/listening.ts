// Stub for /feature spotify-listening: replaced by the implementation.
import type { SongSummary } from "@/lib/music/service";

export type Play = { playedAt: string; track: SongSummary };

export type Suggestion = { track: SongSummary; plays: number };

export type ChosenFrom = "search" | "suggestion" | "playlist";

// Stub for /feature spotify-listening: replaced by the implementation.
export function topPlayed(plays: Play[], now: Date, limit = 3): Suggestion[] {
  void plays;
  void now;
  void limit;
  return [];
}

// Stub for /feature spotify-listening: replaced by the implementation.
export function playCountLabel(plays: number): string {
  void plays;
  return "";
}

// Stub for /feature spotify-listening: replaced by the implementation.
export function hasPlaylistAccess(scopes: readonly string[]): boolean {
  void scopes;
  return undefined as unknown as boolean;
}

// Stub for /feature spotify-listening: replaced by the implementation.
export function chosenFrom(value: unknown): ChosenFrom {
  void value;
  return undefined as unknown as ChosenFrom;
}
