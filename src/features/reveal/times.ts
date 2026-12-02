import "server-only";
import { io } from "next/cache";
import { REVEAL_SCHEDULE } from "@/config";
import { describeMonth, describeTime, weeklyTimesAround } from "@/features/reveal/weekly-time";

export type RevealTimes = {
  now: number;
  // The latest reveal. Its picks are the ones on the Feed.
  previous: number;
  // The upcoming reveal. Picks made now are for this one (it's their reveal_at).
  next: number;
  // Set when test mode is on (see below).
  testEveryMinutes: number | null;
};

// When the latest reveal happened and when the next one is due.
// It reads the clock, so render whatever uses it inside <Suspense>.
export async function getRevealTimes(): Promise<RevealTimes> {
  await io(); // keeps the clock reading out of the pre-built page
  const now = Date.now();

  const testEveryMinutes = testModeMinutes();
  if (testEveryMinutes) {
    const step = testEveryMinutes * 60 * 1000;
    const previous = Math.floor(now / step) * step;
    return { now, previous, next: previous + step, testEveryMinutes };
  }

  return { now, ...weeklyTimesAround(now, REVEAL_SCHEDULE), testEveryMinutes: null };
}

// "Sunday 29 November, 1pm Brisbane time".
export function describeRevealTime(instant: number): string {
  const place = REVEAL_SCHEDULE.timeZone.split("/").at(-1)?.replaceAll("_", " ");
  return `${describeTime(instant, REVEAL_SCHEDULE.timeZone)} ${place} time`;
}

// "November 2026", in the reveal's time zone.
export function describeMonthOf(instant: number): string {
  return describeMonth(instant, REVEAL_SCHEDULE.timeZone);
}

// Test mode, for trying out reveals without waiting a week: add
// DEV_REVEAL_EVERY_MINUTES=3 to .env.local and a reveal happens every 3 minutes.
// It only works with `npm run dev`. Production builds always use the real
// schedule, whatever the setting says.
function testModeMinutes(): number | null {
  if (process.env.NODE_ENV === "production") return null;
  const minutes = Number(process.env.DEV_REVEAL_EVERY_MINUTES);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 24 * 60 ? minutes : null;
}
