// Settings' "Golden records" switch. The page is rendered with
// NotificationSettings as it really is; the other cards are left out.
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setNotificationSwitch } from "@/features/notifications/actions";
import type { NotificationKind } from "@/features/notifications/server";
import { all, parse, wordsOf } from "../admin/outline";
import { fake } from "../support/fake-supabase";

vi.mock("@/features/navigation/back-link", () => ({ BackLink: () => null }));
vi.mock("@/features/settings/photo-form", () => ({ PhotoForm: () => null }));
vi.mock("@/features/settings/name-form", () => ({ NameForm: () => null }));
vi.mock("@/features/feedback/button", () => ({ FeedbackButton: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children),
}));

const { default: SettingsPage } = await import("@/app/(app)/settings/page");
const SETTINGS = "table:notification_settings";
const KIND = "golden_record" as NotificationKind;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2027-01-05T02:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

// Each switch's row, in order: its kind, words and whether it's on.
async function switches() {
  const stream = await renderToReadableStream(createElement(SettingsPage));
  await stream.allReady;
  return all(parse(await new Response(stream).text()), "li").flatMap((row) => {
    const [found] = all(row, (one) => "data-switch" in one.attributes);
    return found ? [{ kind: found.attributes["data-switch"], words: wordsOf(row), on: found.attributes["aria-checked"] }] : [];
  });
}
const golden = async () => (await switches()).find((row) => row.kind === KIND);

describe("the “Golden records” switch", () => {
  it("comes straight after “Comments on your song”, and is on for someone with no settings", async () => {
    fake().answer(SETTINGS, { data: null });
    const rows = await switches();
    const comments = rows.findIndex((row) => row.kind === "comment");
    expect(rows[comments + 1]).toEqual({ kind: KIND, words: "Golden records When someone makes your song their golden record", on: "true" });
  });

  it("shows what's saved", async () => {
    const saved = { reminder: true, reveal: true, friend_request: true, request_accepted: true, comment: true, mix: true };
    fake().answer(SETTINGS, { data: { ...saved, golden_record: false } });
    expect((await golden())?.on).toBe("false");
    fake().answer(SETTINGS, { data: { ...saved, golden_record: true } });
    expect((await golden())?.on).toBe("true");
    // It's asked for, not just there because this test's answer has it.
    const asked = fake().callsFor(SETTINGS).filter((call) => call.method === "select").map((call) => String(call.args[0]));
    expect(asked).not.toEqual([]);
    for (const columns of asked) expect(columns).toMatch(/\bgolden_record\b|\*/);
  });

  it("can be switched off and on again", async () => {
    expect(await setNotificationSwitch(KIND, false)).toEqual({ ok: true });
    expect(await setNotificationSwitch(KIND, true)).toEqual({ ok: true });
    expect(fake().callsFor("rpc:set_notification_setting").map((call) => call.args)).toEqual([
      [{ p_kind: "golden_record", p_on: false }],
      [{ p_kind: "golden_record", p_on: true }],
    ]);
  });
});
