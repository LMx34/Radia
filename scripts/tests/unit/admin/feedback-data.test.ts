// The admin centre's Feedback figures:
// - describeAverage (src/features/admin/feedback.ts): an average to one
//   decimal place, or "–";
// - loadFeedback (src/features/admin/data): admin_feedback_summary() and
//   admin_feedback(), read with the logged-in person's own client;
// - the admin nav's "Feedback" tab, after "Notifications".
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadFeedback } from "@/features/admin/data";
import { describeAverage } from "@/features/admin/feedback";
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

describe("describeAverage", () => {
  it("gives one decimal place, even for a whole number", () => {
    expect([4.3, 4, 10, 3.3333333, 6.6666667].map(describeAverage)).toEqual(["4.3", "4.0", "10.0", "3.3", "6.7"]);
  });

  it("gives 0.0 for an average of 0, and – for no answers", () => {
    expect([0, null].map(describeAverage)).toEqual(["0.0", "–"]);
  });
});

const SUMMARY = "rpc:admin_feedback_summary";
const LIST = "rpc:admin_feedback";
const SUMMARY_ROW = {
  responses: 12,
  enjoyment_count: 9,
  ease_count: 8,
  recommend_count: 7,
  enjoyment_average: 4.25,
  ease_average: 3.5,
  recommend_average: 7.9,
};
const ROWS = [
  {
    id: "f0000002-0000-4000-8000-000000000002",
    user_id: "56565656-5656-4565-8565-565656565656",
    display_name: "Sam",
    sent_at: "2026-12-30T03:00:00+00:00",
    enjoyment: 5,
    ease: 4,
    recommend: 0,
    improvement: "More songs",
    problem: null,
  },
  {
    id: "f0000001-0000-4000-8000-000000000001",
    user_id: "89898989-8989-4898-8898-898989898989",
    display_name: "Riley",
    sent_at: "2026-12-29T03:00:00+00:00",
    enjoyment: null,
    ease: null,
    recommend: null,
    improvement: null,
    problem: "Slow\non Sunday",
  },
];

describe("loadFeedback", () => {
  beforeEach(() => {
    secretKey.used = 0;
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer(SUMMARY, { data: [SUMMARY_ROW] });
    fake().answer(LIST, { data: ROWS });
  });

  it("gives the count, the averages with how many answered, and the responses in the order given", async () => {
    expect(await loadFeedback()).toEqual({
      responses: 12,
      enjoyment: { average: 4.25, count: 9 },
      ease: { average: 3.5, count: 8 },
      recommend: { average: 7.9, count: 7 },
      latest: [
        {
          id: ROWS[0]!.id,
          userId: ROWS[0]!.user_id,
          name: "Sam",
          sentAt: ROWS[0]!.sent_at,
          enjoyment: 5,
          ease: 4,
          recommend: 0,
          improvement: "More songs",
          problem: null,
        },
        {
          id: ROWS[1]!.id,
          userId: ROWS[1]!.user_id,
          name: "Riley",
          sentAt: ROWS[1]!.sent_at,
          enjoyment: null,
          ease: null,
          recommend: null,
          improvement: null,
          problem: "Slow\non Sunday",
        },
      ],
    });
  });

  it("gives no averages and an empty list when nobody has sent any", async () => {
    const nobody = { responses: 0, enjoyment_count: 0, ease_count: 0, recommend_count: 0, enjoyment_average: null, ease_average: null, recommend_average: null };
    fake().answer(SUMMARY, { data: [nobody] });
    fake().answer(LIST, { data: [] });
    const none = { average: null, count: 0 };
    expect(await loadFeedback()).toEqual({ responses: 0, enjoyment: none, ease: none, recommend: none, latest: [] });
  });

  it("uses the logged-in person's own client, never the secret key", async () => {
    await loadFeedback();
    expect([SUMMARY, LIST].map((key) => fake().wasCalled(key))).toEqual([true, true]);
    expect(secretKey.used).toBe(0);
  });

  it.each([SUMMARY, LIST])("throws when %s fails", async (key) => {
    fake().answer(key, { error: { code: "42501", message: "Admins only" } });
    expect(await loadFeedback().catch((thrown: unknown) => thrown)).toBeInstanceOf(Error);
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

describe("the admin nav's Feedback tab", () => {
  it("comes straight after Notifications, at /admin/feedback", () => {
    const found = tabs("/admin");
    const after = found.findIndex((tab) => tab.label === "Notifications") + 1;
    expect(found[after]).toEqual({ href: "/admin/feedback", label: "Feedback", current: false });
  });

  it("is the only tab marked as the current page there", () => {
    expect(tabs("/admin/feedback").filter((tab) => tab.current).map((tab) => tab.label)).toEqual(["Feedback"]);
  });
});
