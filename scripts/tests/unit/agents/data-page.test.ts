// Radia Agents' "Data and spending" page (src/app/admin/agents/data/page.tsx),
// for admins only: this month's spending, and the pull request history with when
// it was last synced. The database is a pretend one; the page is the real one.
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AgentsDataPage from "@/app/admin/agents/data/page";
import { all, parse, wordsOf } from "../admin/outline";
import { signOut } from "../support/user";
import { database } from "./database";
import { watchLogs } from "./logs";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
vi.mock("next/link", async () => ({ default: (await import("../admin/draw-page")).Link }));
vi.mock("next/navigation", async () => {
  const { navigation } = await import("../admin/draw-page");
  const { Redirect } = await import("../support/next");
  return {
    ...navigation,
    usePathname: () => "/admin/agents/data",
    redirect: (url: string) => {
      throw new Redirect(url);
    },
  };
});

const SPENDING = "agent_month_spending";
const STATUS = "agent_sync_status";
const SEARCH = "agent_search_pull_requests";
const FAILED = /Couldn[’']t load [^.]+\. Please try again\./g;

const pulls = Array.from({ length: 20 }, (_, index) => {
  const number = 920 - index;
  const open = index === 1;
  return {
    number,
    title: `Change ${number}`,
    author: "LMx34",
    state: open ? "open" : "merged",
    labels: [],
    opened_at: "2026-12-20T01:00:00+00:00",
    merged_at: open ? null : "2026-12-21T01:00:00+00:00",
  };
});
const status = { last_synced_at: "2026-12-30T17:45:20+00:00", last_failed_at: null, merged: 128, open: 47 };

async function open() {
  const thrown: unknown[] = [];
  let markup = "";
  try {
    const props = { searchParams: Promise.resolve({}), params: Promise.resolve({}) };
    const stream = await renderToReadableStream(createElement(AgentsDataPage as never, props as never), {
      onError: (error) => void thrown.push(error),
      progressiveChunkSize: Number.MAX_SAFE_INTEGER,
    });
    await stream.allReady;
    markup = await new Response(stream).text();
  } catch (error) {
    thrown.push(error);
  }
  const page = parse(markup);
  return { page, words: wordsOf(page), thrown };
}

beforeEach(() => {
  watchLogs();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2027-01-02T02:00:00Z"));
  database.reset();
  database.answer(SPENDING, [{ chat_microdollars: 1_250_000, report_microdollars: 2_100_000 }]);
  database.answer(STATUS, [status]);
  database.answer(SEARCH, pulls);
  return () => vi.useRealTimers();
});

describe("who can open it", () => {
  it("says not found to someone who isn't an admin, and loads nothing", async () => {
    database.notAnAdmin();
    const { thrown } = await open();
    expect(thrown).toContainEqual(expect.objectContaining({ message: "notFound" }));
    expect(database.dataCalls).toEqual([]);
  });

  it("sends a logged-out visitor to the login page, and loads nothing", async () => {
    signOut();
    const { thrown } = await open();
    expect(thrown).toContainEqual(expect.objectContaining({ url: "/login" }));
    expect(database.dataCalls).toEqual([]);
  });

  it("opens for an admin, headed Radia Agents, and loads everything as them", async () => {
    const { page, thrown } = await open();
    expect(all(page, "h1").map(wordsOf)).toEqual(["Radia Agents"]);
    expect(thrown).toEqual([]);
    expect(database.dataCalls.filter((call) => call.by === "server")).toEqual([]);
  });
});

describe("this month's spending", () => {
  it("is shown in total, for chat and for reports, with the limit", async () => {
    const { words } = await open();
    expect(words).toMatch(/\$3\.35\b/);
    expect(words).toMatch(/\$1\.25\b/);
    expect(words).toMatch(/\$2\.10?\b/);
    expect(words).toMatch(/\$10(\.00)?(?![\d.]*\d)/);
  });

  it("is $0 when there hasn't been any", async () => {
    database.answer(SPENDING, [{ chat_microdollars: 0, report_microdollars: 0 }]);
    const { words, thrown } = await open();
    expect(thrown).toEqual([]);
    expect(words).toMatch(/\$0(\.00)?(?![\d.]*\d)/);
    expect(words).not.toMatch(/NaN|undefined|Couldn/);
  });
});

describe("the pull request history", () => {
  it("says when it last synced, and how many are merged and open", async () => {
    const { words } = await open();
    expect(words).toMatch(/\b31(st)?\b|2 days ago/); // 3:45am on 31 December, in Brisbane
    expect(words).toMatch(/\b128\b/);
    expect(words).toMatch(/\b47\b/);
  });

  it("lists the 20 latest, in order, each with a link to it on GitHub", async () => {
    const { page, words } = await open();
    const links = all(page, "a").map((link) => link.attributes.href ?? "").filter((href) => href.includes("/pull/"));
    expect(links).toEqual(pulls.map((pull) => `https://github.com/LMx34/Radia/pull/${pull.number}`));
    for (const pull of pulls) expect(words).toContain(pull.title);
    // Of them all: not only some words, a state or some dates.
    const asked = database.callsOf(SEARCH).map(({ args }) => [args.p_words ?? null, args.p_state ?? null, args.p_from ?? null, args.p_to ?? null]);
    expect(asked).toEqual([[null, null, null, null]]);
  });

  it("has a Sync now button", async () => {
    const { page } = await open();
    expect(all(page, "button").map(wordsOf)).toContain("Sync now");
  });

  it("says when the last sync failed, and still when it last worked", async () => {
    const before = (await open()).words;
    expect(before).not.toMatch(/fail|didn[’']t work/i);
    database.answer(STATUS, [{ ...status, last_failed_at: "2027-01-01T17:45:10+00:00" }]);
    const { words } = await open();
    expect(words).toMatch(/fail|didn[’']t work|couldn[’']t sync/i);
    expect(words).toMatch(/\b31(st)?\b|2 days ago/);
  });

  it("says it hasn't synced yet before the first time, with no pull requests", async () => {
    database.answer(STATUS, [{ last_synced_at: null, last_failed_at: null, merged: 0, open: 0 }]);
    database.answer(SEARCH, []);
    const { page, words, thrown } = await open();
    expect(thrown).toEqual([]);
    expect(words).toMatch(/\b(yet|never)\b/i);
    expect(words).not.toMatch(/Invalid Date|1970|null|NaN|undefined|Couldn/);
    expect(all(page, "button").map(wordsOf)).toContain("Sync now");
  });
});

describe("when a part can't be loaded", () => {
  const DOWN = { code: "57014", message: "Too slow" };

  it("shows the usual message for the spending, and the history as normal", async () => {
    database.fail(SPENDING, DOWN);
    const { words, thrown } = await open();
    expect(thrown).toEqual([]);
    expect(words.match(FAILED)).toHaveLength(1);
    expect(words).toContain("Change 920");
    expect(words).toMatch(/\b128\b/);
  });

  it("shows the usual message for the history, and the spending as normal", async () => {
    database.fail(STATUS, DOWN);
    database.fail(SEARCH, DOWN);
    const { words, thrown } = await open();
    expect(thrown).toEqual([]);
    expect(words).toMatch(FAILED);
    expect(words).toMatch(/\$3\.35\b/);
    expect(words).toMatch(/\$1\.25\b/);
  });
});
