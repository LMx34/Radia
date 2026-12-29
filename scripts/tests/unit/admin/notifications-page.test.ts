// The admin centre's Notifications page (src/app/admin/notifications/page.tsx),
// for admins only: a pie chart of where everyone stands, cards for people with
// notifications on, people who've lost them and registered devices, and a bar
// chart of the kinds people have switched off. The database is the fake, so
// the page, its loader and its charts are the real ones.
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";
import { rowFor, sections, textOf, visible } from "./markup";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children),
}));

const { default: AdminNotificationsPage } = await import("@/app/admin/notifications/page");

const LABELS = ["Confirmed", "Maybe later", "Don’t ask again", "No answer yet"];

const ROW = {
  people: 80,
  confirmed: 36,
  later: 20,
  declined: 8,
  no_answer: 16,
  lost: 5,
  devices_apple: 31,
  devices_google: 14,
  devices_other: 2,
  off_reminder: 11,
  off_reveal: 3,
  off_friend_request: 6,
  off_request_accepted: 9,
  off_comment: 12,
  off_mix: 17,
};

// The page's markup, and anything thrown while drawing it.
async function open(): Promise<{ markup: string; thrown: unknown[] }> {
  const thrown: unknown[] = [];
  try {
    const props = { searchParams: Promise.resolve({}), params: Promise.resolve({}) };
    const stream = await renderToReadableStream(createElement(AdminNotificationsPage as never, props as never), {
      onError: (error) => void thrown.push(error),
    });
    await stream.allReady;
    return { markup: await new Response(stream).text(), thrown };
  } catch (error) {
    return { markup: "", thrown: [...thrown, error] };
  }
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake().answer("rpc:is_admin", { data: true });
  fake().answer("rpc:admin_notification_stats", { data: [ROW] });
});

describe("who can open the Notifications page", () => {
  it("says not found to someone who isn't an admin, and loads no figures", async () => {
    fake().answer("rpc:is_admin", { data: false });
    const { markup, thrown } = await open();
    expect(thrown).toContainEqual(expect.objectContaining({ message: "notFound" }));
    expect(fake().wasCalled("rpc:admin_notification_stats")).toBe(false);
    expect(textOf(markup)).not.toContain("Confirmed");
  });

  it("sends a logged-out visitor to the login page, and loads no figures", async () => {
    signOut();
    const { thrown } = await open();
    expect(thrown).toContainEqual(expect.objectContaining({ url: "/login" }));
    expect(fake().wasCalled("rpc:admin_notification_stats")).toBe(false);
  });

  it("opens for an admin, headed Notifications", async () => {
    const { markup, thrown } = await open();
    expect(textOf(markup.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? "")).toBe("Notifications");
    expect(thrown).toEqual([]);
  });
});

describe("the Notifications page's figures", () => {
  // The panel or card whose words match.
  const sectionWith = (markup: string, ...words: RegExp[]) =>
    sections(visible(markup)).filter((text) => words.every((word) => word.test(text)));

  it("shows where everyone stands, each slice with its count and percentage", async () => {
    const { markup } = await open();
    expect(textOf(markup)).toContain("Where everyone stands");
    const panel = visible(markup).slice(visible(markup).indexOf("Where everyone stands"));
    const rows = LABELS.map((label) => (rowFor(panel, label, LABELS).match(/\d+%?/g) ?? []).sort((one, other) => one.length - other.length));
    expect(rows).toEqual([["36", "45%"], ["20", "25%"], ["8", "10%"], ["16", "20%"]]);
  });

  it("has a card for people with notifications on: how many, and the share of everyone", async () => {
    const { markup } = await open();
    const cards = sectionWith(markup, /notifications on|confirmed/i, /\b36\b/, /\b45%/).filter((text) => !text.includes("Maybe later"));
    expect(cards).toHaveLength(1);
  });

  it("has a card for people who've lost them", async () => {
    const { markup } = await open();
    expect(sectionWith(markup, /\blost\b/i, /\b5\b/)).toHaveLength(1);
  });

  it("has a card for registered devices, split into Apple, Google and other", async () => {
    const { markup } = await open();
    const cards = sectionWith(markup, /devices/i, /\b47\b/, /Apple/, /Google/, /other/i);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatch(/\b31\W{0,3}Apple|Apple\W{0,3}31\b/);
    expect(cards[0]).toMatch(/\b14\W{0,3}Google|Google\W{0,3}14\b/);
    expect(cards[0]).toMatch(/\b2\W{0,3}other|other\W{0,3}2\b/i);
  });

  it("charts how many people have switched off each of the six kinds", async () => {
    const { markup } = await open();
    const at = markup.indexOf("Switched off");
    expect(at).toBeGreaterThan(-1);
    // Read from the chart's table of the same numbers, as every admin chart has.
    const rows = [...markup.slice(at).matchAll(/<tr[\s>][\s\S]*?<\/tr>/g)].map(([row]) => textOf(row));
    for (const [kind, count] of [
      [/reminders/i, 11],
      [/reveal/i, 3],
      [/friend requests/i, 6],
      [/accepted/i, 9],
      [/comments/i, 12],
      [/midweek mix/i, 17],
    ] as const) {
      const found = rows.filter((row) => kind.test(row));
      expect(found, String(kind)).toHaveLength(1);
      expect(found[0].match(/\d+/)?.[0], String(kind)).toBe(String(count));
    }
  });

  it("shows zeros and no broken numbers when there are no accounts", async () => {
    fake().answer("rpc:admin_notification_stats", { data: [Object.fromEntries(Object.keys(ROW).map((key) => [key, 0]))] });
    const { markup, thrown } = await open();
    expect(thrown).toEqual([]);
    const seen = visible(markup);
    const panel = seen.slice(seen.indexOf("Where everyone stands"));
    expect(LABELS.map((label) => rowFor(panel, label, LABELS).match(/\d+%?/g)?.sort((one, other) => one.length - other.length))).toEqual(
      LABELS.map(() => ["0", "0%"]),
    );
    expect(textOf(markup)).not.toMatch(/NaN|Infinity/);
  });

  it("says the figures couldn't be loaded, like the other admin pages, when the database fails", async () => {
    fake().answer("rpc:admin_notification_stats", { error: { code: "XX000", message: "down" } });
    const { markup, thrown } = await open();
    expect(textOf(markup)).toMatch(/Couldn’t load .+\. Please try again\./);
    expect(textOf(markup)).not.toContain("Maybe later");
    expect(thrown).toEqual([]);
  });
});
