import { percentOf } from "./numbers";

// The admin centre's Notifications page: its figures, and the pie chart's
// slices. Pure; the figures are loaded in ./data/notifications.ts.

export type NotificationStats = {
  people: number;
  confirmed: number; // at least one registered device, whatever they answered
  later: number;
  declined: number;
  noAnswer: number;
  lost: number; // answered "on", but no registered device any more (part of noAnswer too)
  devices: { apple: number; google: number; other: number };
  // People with notifications on who've turned each kind off in Settings.
  switchedOff: {
    reminder: number;
    reveal: number;
    friend_request: number;
    request_accepted: number;
    comment: number;
    mix: number;
  };
};

// Everyone, once each, by where they stand. Whole percentages, which may not
// add up to exactly 100.
export function answerSlices(stats: NotificationStats): { label: string; count: number; percent: number }[] {
  const slice = (label: string, count: number) => ({
    label,
    count,
    percent: percentOf(count, stats.people) ?? 0,
  });
  return [
    slice("Confirmed", stats.confirmed),
    slice("Maybe later", stats.later),
    slice("Don’t ask again", stats.declined),
    slice("No answer yet", stats.noAnswer),
  ];
}
