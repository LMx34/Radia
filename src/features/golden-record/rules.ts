import { GOLDEN_RECORD_FROM } from "@/config";
import type { Preferences } from "@/features/first-run/preferences";

// The golden record's rules: each week, each person gives one to their
// favourite of the songs other people picked. Pure. The database enforces
// them (give_golden_record and take_back_golden_record).

const FIRST_REVEAL = Date.parse(GOLDEN_RECORD_FROM);

// Whether a reveal's posts have golden records at all.
export function hasGoldenRecords(revealAt: number): boolean {
  return revealAt >= FIRST_REVEAL;
}

// Until the next reveal: so only on the latest revealed week's posts.
export function canChangeGoldenRecord(revealAt: number, latestReveal: number): boolean {
  return hasGoldenRecords(revealAt) && revealAt === latestReveal;
}

// The first week with golden records, when the introduction says "New this week".
export function isFirstGoldenWeek(latestReveal: number): boolean {
  return latestReveal === FIRST_REVEAL;
}

// "Meet the golden record" shows once per account, over the first Feed with
// someone else's song on it.
export function shouldShowGoldenIntro({
  preferences,
  latestReveal,
  othersPosts,
}: {
  preferences: Preferences;
  latestReveal: number;
  othersPosts: number;
}): boolean {
  return hasGoldenRecords(latestReveal) && othersPosts > 0 && preferences.goldenRecordIntro !== "seen";
}

// The last line of who gave one: how many aren't named, as you're not
// connected to them. Null when everyone is.
export function hiddenGiversLine(total: number, named: number): string | null {
  const hidden = total - named;
  if (hidden <= 0) return null;
  return `and ${hidden === 1 ? "1 person" : `${hidden} people`} you’re not connected to`;
}

// For screen readers: "1 golden record", "3 golden records", or "" with none.
export function goldenRecordsLabel(count: number): string {
  if (count <= 0) return "";
  return count === 1 ? "1 golden record" : `${count} golden records`;
}
