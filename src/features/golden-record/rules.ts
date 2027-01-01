// Stub for /feature golden-record: replaced by the implementation.
import type { Preferences } from "@/features/first-run/preferences";

export function canChangeGoldenRecord(revealAt: number, latestReveal: number): boolean {
  void revealAt;
  void latestReveal;
  return false;
}

export function shouldShowGoldenIntro(options: { preferences: Preferences; latestReveal: number; othersPosts: number }): boolean {
  void options;
  return false;
}

export function hiddenGiversLine(total: number, named: number): string | null {
  void total;
  void named;
  return null;
}

export function goldenRecordsLabel(count: number): string {
  void count;
  return "";
}
