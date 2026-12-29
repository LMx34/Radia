// The admin centre's Notifications figures:
// - answerSlices (src/features/admin/notifications.ts): the pie chart's four
//   slices, in a fixed order, with whole percentages of everyone;
// - loadNotificationStats (src/features/admin/data.ts): the one row of
//   admin_notification_stats(), read with the logged-in person's own client
//   (never the secret key), and an error if it can't be loaded;
// - the admin nav's "Notifications" tab, at /admin/notifications.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { loadNotificationStats } from "@/features/admin/data";
import { answerSlices, type NotificationStats } from "@/features/admin/notifications";
import { fake } from "../support/fake-supabase";

const pathname = vi.hoisted(() => ({ current: "/admin" }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => pathname.current,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));

// The secret-key client must never be used here: count any use of it.
const secretKey = vi.hoisted(() => ({ used: 0 }));
vi.mock("@/lib/supabase/admin", async () => {
  const { fake } = await import("../support/fake-supabase");
  return {
    createAdminClient: () => {
      secretKey.used += 1;
      return fake().client;
    },
  };
});

const { AdminNav } = await import("@/features/admin/nav");

const stats = (changes: Partial<NotificationStats>): NotificationStats => ({
  people: 0,
  confirmed: 0,
  later: 0,
  declined: 0,
  noAnswer: 0,
  lost: 0,
  devices: { apple: 0, google: 0, other: 0 },
  switchedOff: { reminder: 0, reveal: 0, friend_request: 0, request_accepted: 0, comment: 0, mix: 0 },
  ...changes,
});

describe("answerSlices", () => {
  it("gives Confirmed, Maybe later, Don’t ask again and No answer yet, with counts and percentages of everyone", () => {
    expect(answerSlices(stats({ people: 20, confirmed: 9, later: 5, declined: 2, noAnswer: 4 }))).toEqual([
      { label: "Confirmed", count: 9, percent: 45 },
      { label: "Maybe later", count: 5, percent: 25 },
      { label: "Don’t ask again", count: 2, percent: 10 },
      { label: "No answer yet", count: 4, percent: 20 },
    ]);
  });

  it("keeps slices nobody is in, with 0", () => {
    expect(answerSlices(stats({ people: 3, confirmed: 3 }))).toEqual([
      { label: "Confirmed", count: 3, percent: 100 },
      { label: "Maybe later", count: 0, percent: 0 },
      { label: "Don’t ask again", count: 0, percent: 0 },
      { label: "No answer yet", count: 0, percent: 0 },
    ]);
  });

  it("rounds each percentage to a whole number, even if they don't add up to 100", () => {
    // A sixth is 16.7%, and a third 33.3%.
    const slices = answerSlices(stats({ people: 6, confirmed: 1, later: 1, declined: 2, noAnswer: 2 }));
    expect(slices.map((slice) => slice.percent)).toEqual([17, 17, 33, 33]);
    const thirds = answerSlices(stats({ people: 3, confirmed: 1, later: 1, declined: 1 }));
    expect(thirds.map((slice) => slice.percent)).toEqual([33, 33, 33, 0]);
  });

  it("gives 0% for every slice when there are no accounts", () => {
    expect(answerSlices(stats({}))).toEqual([
      { label: "Confirmed", count: 0, percent: 0 },
      { label: "Maybe later", count: 0, percent: 0 },
      { label: "Don’t ask again", count: 0, percent: 0 },
      { label: "No answer yet", count: 0, percent: 0 },
    ]);
  });

  it("doesn't count lost people twice: they're already in No answer yet", () => {
    const slices = answerSlices(stats({ people: 10, confirmed: 5, noAnswer: 5, lost: 3 }));
    expect(slices.map((slice) => slice.count)).toEqual([5, 0, 0, 5]);
  });
});

// Every figure different, so a mix-up shows.
const ROW = {
  people: 120,
  confirmed: 50,
  later: 30,
  declined: 16,
  no_answer: 24,
  lost: 7,
  devices_apple: 41,
  devices_google: 19,
  devices_other: 3,
  off_reminder: 11,
  off_reveal: 2,
  off_friend_request: 5,
  off_request_accepted: 6,
  off_comment: 8,
  off_mix: 13,
};

describe("loadNotificationStats", () => {
  it("turns admin_notification_stats()'s one row into the page's figures", async () => {
    fake().answer("rpc:admin_notification_stats", { data: [ROW] });
    expect(await loadNotificationStats()).toEqual({
      people: 120,
      confirmed: 50,
      later: 30,
      declined: 16,
      noAnswer: 24,
      lost: 7,
      devices: { apple: 41, google: 19, other: 3 },
      switchedOff: { reminder: 11, reveal: 2, friend_request: 5, request_accepted: 6, comment: 8, mix: 13 },
    });
  });

  it("uses the logged-in person's own client, never the secret key", async () => {
    secretKey.used = 0;
    fake().answer("rpc:admin_notification_stats", { data: [ROW] });
    await loadNotificationStats();
    expect(fake().wasCalled("rpc:admin_notification_stats")).toBe(true);
    expect(secretKey.used).toBe(0);
  });

  it("throws when the database refuses or fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:admin_notification_stats", { error: { code: "42501", message: "Admins only" } });
    const outcome = await loadNotificationStats().catch((thrown: unknown) => thrown);
    expect(outcome).toBeInstanceOf(Error);
  });
});

function tabs(path: string) {
  pathname.current = path;
  const markup = renderToStaticMarkup(createElement(AdminNav));
  return [...markup.matchAll(/<a([^>]*)>([\s\S]*?)<\/a>/g)].map((link) => ({
    href: link[1].match(/href="([^"]*)"/)?.[1],
    label: link[2].replace(/<[^>]*>/g, "").trim(),
    current: /aria-current="page"/.test(link[1]),
  }));
}

describe("the admin nav's Notifications tab", () => {
  it("is there, at /admin/notifications", () => {
    expect(tabs("/admin")).toContainEqual({ href: "/admin/notifications", label: "Notifications", current: false });
  });

  it("is the only tab marked as the current page there", () => {
    expect(tabs("/admin/notifications").filter((tab) => tab.current).map((tab) => tab.label)).toEqual(["Notifications"]);
  });
});
