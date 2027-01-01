// When "Meet the golden record" shows over the Feed, how it holds back the
// reveal, and what closing it remembers. The Feed's own page is loaded from a
// pretend database (../reactions/database.ts), then drawn on a pretend phone
// (./kit.ts). What else the page has (the mix's bar, suggestions, feedback…)
// is left out.
import { cloneElement, createElement, isValidElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveGoldenIntroSeen } from "@/features/golden-record/actions";
import { all } from "../admin/outline";
import { database } from "../reactions/database";
import { COVER, SAM, YOU } from "../reactions/people";
import { signIn } from "../support/user";
import { newPhone, openPage, type Page, type Phone } from "./kit";

vi.mock("react", async (original) => (await import("./kit")).withEffects(await original()));
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  flushSync: (callback: () => unknown) => callback(),
  createPortal: (children: ReactNode) => children,
}));
vi.mock("@/lib/supabase/server", () => import("../reactions/database"));
vi.mock("next/link", async () => ({ default: (await import("../reactions/stand-ins")).Link }));
vi.mock("next/image", async () => ({ default: (await import("../reactions/stand-ins")).Picture }));
vi.mock("next/navigation", async () => (await import("../reactions/stand-ins")).navigation);
vi.mock("next/font/google", () => ({ Bebas_Neue: () => ({ className: "bebas", style: {} }) }));
vi.mock("@/features/golden-record/actions", () => ({ setGoldenRecord: vi.fn(), saveGoldenIntroSeen: vi.fn() }));
vi.mock("@/components/pull-to-refresh", () => ({ PullToRefresh: () => null }));
vi.mock("@/features/feedback/prompt", () => ({ FeedbackPrompt: async () => null }));
vi.mock("@/features/festive/backdrop", () => ({ FestiveBackdrop: () => null }));
vi.mock("@/features/first-friends/card", () => ({ FirstFriends: () => null }));
vi.mock("@/features/first-run/feed-pill-slot", () => ({ FeedNotificationsPill: () => null }));
vi.mock("@/features/mix/feed-bar", () => ({ FeedMixBar: () => null }));
vi.mock("@/features/navigation/feed-place-keeper", () => ({ FeedPlaceKeeper: () => null }));
vi.mock("@/features/reveal/refresh-at", () => ({ RefreshAt: () => null }));
vi.mock("@/features/reveal/burst", () => ({ Burst: () => null }));
vi.mock("@/features/suggestions/section", () => ({ FeedSuggestions: () => null }));

const { default: FeedPage } = await import("@/app/(app)/feed/page");
const saveSeen = vi.mocked(saveGoldenIntroSeen);

const WEEK = 7 * 24 * 60 * 60 * 1000;
const FIRST = Date.parse("2027-01-03T03:00:00Z"); // Sunday 3 January 2027, 1pm in Brisbane
const TITLE = "Meet the golden record";
const HOUR = 60 * 60 * 1000;

type Author = { id: string; name: string; photo: string | null };
const pick = (number: number, by: Author, revealAt: number) => ({
  id: `aaaaaaaa-0000-4000-8000-00000000000${number}`,
  user_id: by.id,
  created_at: new Date(revealAt - 60_000 * (10 - number)).toISOString(),
  reveal_at: new Date(revealAt).toISOString(),
  spotify_track_id: "track",
  track_name: "HUMBLE.",
  artist_name: "Kendrick Lamar",
  album_name: "DAMN.",
  album_art_url: COVER,
  album_colour: null,
  spotify_url: "https://open.spotify.com/track/x",
  preview_url: null,
  music: null,
  caption: null,
  profiles: { display_name: by.name, avatar_url: by.photo },
  comments: [],
  likes: [],
  golden_records: [],
});

// The page's server parts, worked out as the server would before sending it.
async function onServer(node: unknown): Promise<ReactNode> {
  if (node instanceof Promise) return onServer(await node);
  if (Array.isArray(node)) return Promise.all(node.map(onServer)) as Promise<ReactNode>;
  if (!isValidElement<{ children?: ReactNode }>(node)) return node as ReactNode;
  const { type, props } = node;
  if (typeof type === "function" && type.constructor.name === "AsyncFunction") {
    return onServer((type as (props: object) => unknown)(props));
  }
  if (props.children === undefined) return node;
  const children = await onServer(props.children);
  return cloneElement(node, { children });
}

type Opening = { at?: number; posts?: Author[]; reveal?: boolean; seen?: boolean };
async function openFeed(phone: Phone, { at = FIRST + HOUR, posts = [SAM, YOU], reveal = false, seen = false }: Opening = {}): Promise<Page> {
  vi.setSystemTime(at);
  const latest = at < FIRST ? FIRST - WEEK : FIRST + Math.floor((at - FIRST) / WEEK) * WEEK;
  database.holds("picks", posts.map((by, index) => pick(index + 1, by, latest)));
  database.holds("golden_records", []);
  database.gives("golden_record_counts", []);
  database.gives("my_preferences", seen ? { goldenRecordIntro: "seen" } : {});
  const searchParams = Promise.resolve(reveal ? { reveal: "1" } : {});
  const sent = await onServer((FeedPage as (props: unknown) => ReactNode)({ searchParams }));
  return openPage(phone, () => createElement("main", null, sent));
}
const showing = (page: Page) => page.words().includes(TITLE);
const close = async (page: Page) => {
  await page.tapButton("Show me the songs");
  await page.wait(1000);
};
const states = (page: Page) => all(page.tree(), (one) => "data-state" in one.attributes && all(one, "article").length > 0).map((one) => one.attributes["data-state"]);
// Scrolls past every post, giving each time to unveil.
async function scrollPast(page: Page, phone: Phone) {
  for (let post = 0; post < 4; post += 1) {
    phone.scrollThrough();
    await page.wait(1000);
  }
}

let phone: Phone;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FIRST);
  vi.spyOn(console, "error").mockImplementation(() => {});
  signIn({ photo: YOU.photo });
  database.reset();
  phone = newPhone();
  saveSeen.mockReset();
  saveSeen.mockResolvedValue({ saved: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("who sees it", () => {
  it("shows over the Feed the first time an account opens it, from the 3 January reveal", async () => {
    const page = await openFeed(phone, { at: FIRST });
    expect(showing(page)).toBe(true);
    expect(all(page.tree(), "article")).toHaveLength(2);
  });

  it("doesn't show a second before the reveal", async () => {
    expect([showing(await openFeed(phone, { at: FIRST - 1000 })), showing(await openFeed(newPhone(), { at: FIRST }))]).toEqual([false, true]);
  });

  it("doesn't show to an account that has seen it, on any device", async () => {
    expect([showing(await openFeed(phone)), showing(await openFeed(newPhone(), { seen: true }))]).toEqual([true, false]);
  });

  it("waits for a Feed with someone else's song", async () => {
    const shown = [
      showing(await openFeed(newPhone(), { posts: [] })),
      showing(await openFeed(newPhone(), { posts: [YOU] })),
      showing(await openFeed(newPhone(), { posts: [YOU, SAM] })),
    ];
    expect(shown).toEqual([false, false, true]);
    expect(saveSeen).not.toHaveBeenCalled();
  });

  it("says “New this week” during the first week only", async () => {
    const words = async (at: number) => (await openFeed(newPhone(), { at })).words();
    expect(await words(FIRST + WEEK - 1000)).toMatch(/New this week/i);
    const later = await words(FIRST + WEEK);
    expect(later).toContain(TITLE);
    expect(later).not.toMatch(/New this week/i);
  });
});

describe("closing it", () => {
  it("leaves the Feed and counts as seen", async () => {
    const page = await openFeed(phone);
    expect(showing(page)).toBe(true);
    await close(page);
    expect(showing(page)).toBe(false);
    expect(all(page.tree(), "article")).toHaveLength(2);
    expect(saveSeen).toHaveBeenCalledTimes(1);
  });

  it("counts as seen with Esc and the back gesture too", async () => {
    const page = await openFeed(phone);
    await page.goBack();
    await page.wait(1000);
    expect(showing(page)).toBe(false);
    expect(saveSeen).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the server couldn't save it", async () => ({ saved: false })],
    ["the phone is offline", async () => Promise.reject(new Error("offline"))],
  ])("is remembered on this device when %s", async (_, answer) => {
    saveSeen.mockImplementation(answer);
    const page = await openFeed(phone);
    expect(showing(page)).toBe(true);
    await close(page);
    await page.settle();
    expect(showing(page)).toBe(false);
    expect(showing(await openFeed(phone))).toBe(false);
    expect(showing(await openFeed(newPhone()))).toBe(true);
  });
});

describe("when the reveal is about to play", () => {
  it("unveils no post until it's closed, then plays as usual", async () => {
    const page = await openFeed(phone, { reveal: true });
    expect(showing(page)).toBe(true);
    await scrollPast(page, phone);
    expect(states(page)).toEqual(["sealed", "sealed"]);
    await close(page);
    expect(states(page)[1]).toBe("sealed");
    await scrollPast(page, phone);
    expect(states(page)).toEqual(["shown", "shown"]);
  });

  it("plays straight away for someone who has seen it", async () => {
    expect(showing(await openFeed(phone, { reveal: true }))).toBe(true);
    phone = newPhone(); // from here on, its timers and scrolling are the ones in use
    const page = await openFeed(phone, { reveal: true, seen: true });
    await scrollPast(page, phone);
    expect(states(page)).toEqual(["shown", "shown"]);
  });
});
