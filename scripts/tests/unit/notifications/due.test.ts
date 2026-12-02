// When the weekly notifications are due (dueNotifications in
// src/features/notifications/server.ts): the reveal in the hour after it,
// the reminder in the hour from 3 hours before, and never late.
import { describe, expect, it } from "vitest";
import { REMINDER_HOURS_BEFORE_REVEAL, REVEAL_SCHEDULE } from "@/config";
import { dueNotifications } from "@/features/notifications/server";
import { weeklyTimesAround } from "@/features/reveal/weekly-time";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const previous = Date.parse("2026-11-29T03:00:00Z");
const next = Date.parse("2026-12-06T03:00:00Z");
const due = (now: number) => dueNotifications(now, previous, next, 3);

describe("the reveal notification", () => {
  it("is due from the reveal for an hour", () => {
    expect(due(previous)).toEqual({ reveal: previous });
    expect(due(previous + 59 * MINUTE + 59_999)).toEqual({ reveal: previous });
  });

  it("isn't due an hour after, or before the reveal", () => {
    expect(due(previous + HOUR)).toEqual({});
    expect(due(previous - 1)).toEqual({});
  });
});

describe("the reminder", () => {
  const reminderAt = next - 3 * HOUR;

  it("is due from 3 hours before the next reveal, for an hour, for that reveal", () => {
    expect(due(reminderAt)).toEqual({ reminder: next });
    expect(due(reminderAt + HOUR - 1)).toEqual({ reminder: next });
  });

  it("isn't due a moment before, or an hour after", () => {
    expect(due(reminderAt - 1)).toEqual({});
    expect(due(reminderAt + HOUR)).toEqual({});
  });

  it("is never due at or after the reveal, even with a long reminder window", () => {
    const halfHourBefore = dueNotifications(next - 30 * MINUTE, previous, next, 0.5);
    expect(halfHourBefore).toEqual({ reminder: next });
    expect(dueNotifications(next, previous, next, 0.5)).toEqual({});
  });
});

describe("over a whole week, checked every 15 minutes as the timer does", () => {
  it("each notification is due at exactly 4 checks, for the right reveal", () => {
    const counts = { reveal: 0, reminder: 0 };
    const weekStart = Date.parse("2026-11-29T03:00:00Z");
    for (let now = weekStart; now < weekStart + 7 * 24 * HOUR; now += 15 * MINUTE) {
      const times = weeklyTimesAround(now, REVEAL_SCHEDULE);
      const found = dueNotifications(now, times.previous, times.next, REMINDER_HOURS_BEFORE_REVEAL);
      if (found.reveal !== undefined) {
        counts.reveal += 1;
        expect(found.reveal).toBe(weekStart);
      }
      if (found.reminder !== undefined) {
        counts.reminder += 1;
        expect(found.reminder).toBe(weekStart + 7 * 24 * HOUR);
      }
    }
    expect(counts).toEqual({ reveal: 4, reminder: 4 });
  });
});
