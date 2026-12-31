// Settings' notification switches (/feature more-notifications): a new
// "Midweek Mix" switch, and the reminder switch renamed "Pick reminders",
// whose hint names both times (the Saturday last call and the Sunday
// reminder), worked out from REVEAL_SCHEDULE. The page
// (src/app/(app)/settings/page.tsx) is rendered with NotificationSettings
// (src/features/notifications/settings.tsx) as it really is; only the other
// cards and the back link are swapped for plain stand-ins.
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REMINDER_HOURS_BEFORE_REVEAL, REVEAL_SCHEDULE } from "@/config";
import { describeWeekdayClock, weeklyTimesAround } from "@/features/reveal/weekly-time";
import { fake } from "../support/fake-supabase";

vi.mock("@/features/navigation/back-link", () => ({ BackLink: () => null }));
vi.mock("@/features/settings/photo-form", () => ({ PhotoForm: () => null }));
vi.mock("@/features/settings/name-form", () => ({ NameForm: () => null }));
vi.mock("@/features/feedback/button", () => ({ FeedbackButton: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children),
}));

const { default: SettingsPage } = await import("@/app/(app)/settings/page");

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-09T02:00:00Z"); // a Wednesday

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

async function render(): Promise<string> {
  const stream = await renderToReadableStream(createElement(SettingsPage));
  await stream.allReady;
  return new Response(stream).text();
}

// Each switch's row: its words (label and hint, tags removed) and whether
// it's on, found by the switch's kind.
function switchRow(markup: string, kind: string): { text: string; on: string | null } | null {
  const items = markup.match(/<li[\s>][\s\S]*?<\/li>/g) ?? [];
  const item = items.find((found) => found.includes(`data-switch="${kind}"`));
  if (!item) return null;
  const text = item
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  const on = item.match(/aria-checked="(true|false)"/)?.[1] ?? null;
  return { text, on };
}

describe("the notification switches in Settings", () => {
  it("has a 'Midweek Mix' switch, for when the mix opens and closes", async () => {
    const row = switchRow(await render(), "mix");
    expect(row?.text).toBe("Midweek Mix When the Midweek Mix opens and closes");
  });

  it("calls the reminder switch 'Pick reminders', naming both times from the reveal schedule", async () => {
    const { next } = weeklyTimesAround(NOW, REVEAL_SCHEDULE);
    const zone = REVEAL_SCHEDULE.timeZone;
    const lastCall = describeWeekdayClock(next - 24 * HOUR, zone);
    const reminder = describeWeekdayClock(next - REMINDER_HOURS_BEFORE_REVEAL * HOUR, zone);
    const row = switchRow(await render(), "reminder");
    expect(row?.text).toBe(`Pick reminders ${lastCall} and ${reminder}, if you haven’t picked a song yet`);
  });

  it("reads 'Saturday 1pm and Sunday 10am' with the Sunday 1pm reveal", async () => {
    const row = switchRow(await render(), "reminder");
    expect(row?.text).toBe("Pick reminders Saturday 1pm and Sunday 10am, if you haven’t picked a song yet");
  });

  it("shows the Midweek Mix switch on for someone with no settings yet", async () => {
    fake().answer("table:notification_settings", { data: null });
    expect(switchRow(await render(), "mix")?.on).toBe("true");
  });

  it("shows the Midweek Mix switch as it's saved", async () => {
    const saved = { reminder: true, reveal: true, friend_request: true, request_accepted: true, comment: true };
    fake().answer("table:notification_settings", { data: { ...saved, mix: false } });
    expect(switchRow(await render(), "mix")?.on).toBe("false");
    fake().answer("table:notification_settings", { data: { ...saved, mix: true } });
    expect(switchRow(await render(), "mix")?.on).toBe("true");
  });
});
