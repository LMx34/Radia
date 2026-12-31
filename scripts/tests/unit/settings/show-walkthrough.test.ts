// Settings' "Show the walkthrough" link (src/app/(app)/settings/page.tsx),
// for every account. The page's other cards are swapped for plain stand-ins.
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { textOf } from "../admin/markup";
import { fake } from "../support/fake-supabase";

vi.mock("@/features/navigation/back-link", () => ({ BackLink: () => null }));
vi.mock("@/features/settings/photo-form", () => ({ PhotoForm: () => null }));
vi.mock("@/features/settings/name-form", () => ({ NameForm: () => null }));
vi.mock("@/features/feedback/button", () => ({ FeedbackButton: () => null }));
vi.mock("@/features/notifications/settings", () => ({ NotificationSettings: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children),
}));

const { default: SettingsPage } = await import("@/app/(app)/settings/page");

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2027-01-01T02:00:00Z"), toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

async function links(): Promise<[string, string][]> {
  const stream = await renderToReadableStream(createElement(SettingsPage));
  await stream.allReady;
  const markup = await new Response(stream).text();
  return [...markup.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(([, href, inside]) => [textOf(inside), href]);
}

it("has Show the walkthrough, for old and new accounts, beside Show the setup again", async () => {
  for (const created_at of ["2026-11-26T00:00:00+00:00", "2027-01-01T01:00:00+00:00"]) {
    fake().answer("table:profiles", { data: { created_at } });
    const found = await links();
    expect(found).toContainEqual(["Show the setup again", "/?setup=1"]);
    expect(found, created_at).toContainEqual(["Show the walkthrough", "/?walkthrough=1"]);
  }
});
