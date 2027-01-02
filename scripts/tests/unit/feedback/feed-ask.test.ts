// The Feed's ask for feedback, as the step after "Meet the Golden Record"
// (src/features/feedback/ask-gate.tsx): the order, what each button does, how
// both hold back the reveal, and what's remembered. The page is loaded and
// drawn as in ../golden-record/feed-intro.test.ts.
import { cloneElement, createElement, isValidElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveFeedbackAsk } from "@/features/feedback/actions";
import { saveGoldenIntroSeen } from "@/features/golden-record/actions";
import { all, wordsOf } from "../admin/outline";
import { database } from "../reactions/database";
import { newPhone, openPage, type Page, type Phone } from "../golden-record/kit";
import { COVER, SAM, YOU } from "../reactions/people";
import { signIn, testUser } from "../support/user";

vi.mock("react", async (original) => (await import("../golden-record/kit")).withEffects(await original()));
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  flushSync: (callback: () => unknown) => callback(),
  createPortal: (children: ReactNode) => children,
}));
vi.mock("@/lib/supabase/server", () => import("../reactions/database"));
vi.mock("next/link", async () => ({ default: (await import("../reactions/stand-ins")).Link }));
vi.mock("next/image", async () => ({ default: (await import("../reactions/stand-ins")).Picture }));
// The same router every time, as in the app: a new one would close the survey.
vi.mock("next/navigation", async () => {
  const { navigation } = await import("../reactions/stand-ins");
  const router = navigation.useRouter();
  return { ...navigation, useRouter: () => router };
});
vi.mock("next/font/google", () => ({ Bebas_Neue: () => ({ className: "bebas", style: {} }) }));
vi.mock("@/features/golden-record/actions", () => ({ setGoldenRecord: vi.fn(), saveGoldenIntroSeen: vi.fn() }));
vi.mock("@/features/feedback/actions", () => ({ saveFeedbackAsk: vi.fn(), sendFeedback: vi.fn() }));
vi.mock("@/components/pull-to-refresh", () => ({ PullToRefresh: () => null }));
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
const saveAsk = vi.mocked(saveFeedbackAsk);

const WEEK = 7 * 24 * 60 * 60 * 1000;
const FIRST = Date.parse("2027-01-03T03:00:00Z"); // Sunday 3 January 2027, 1pm in Brisbane
const GOLDEN = "Meet the Golden Record";
const ASK = "How’s Radia going for you?";
const SURVEY = "How much are you enjoying Radia?";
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

type Opening = { at?: number; posts?: Author[]; reveal?: boolean; preferences?: object; joined?: string; sent?: boolean };
async function openFeed(
  phone: Phone,
  { at = FIRST + HOUR, posts = [SAM, YOU], reveal = false, preferences = {}, joined = "2026-12-01T00:00:00Z", sent = false }: Opening = {},
): Promise<Page> {
  vi.setSystemTime(at);
  const latest = FIRST + Math.floor((at - FIRST) / WEEK) * WEEK;
  database.holds("picks", posts.map((by, index) => pick(index + 1, by, latest)));
  database.holds("golden_records", []);
  database.holds("profiles", [{ id: testUser.id, display_name: "You", avatar_url: null, created_at: joined }]);
  database.gives("golden_record_counts", []);
  database.gives("my_preferences", preferences);
  database.gives("has_sent_feedback", sent);
  const searchParams = Promise.resolve(reveal ? { reveal: "1" } : {});
  const page = await onServer((FeedPage as (props: unknown) => ReactNode)({ searchParams }));
  return openPage(phone, () => createElement("main", null, page));
}
const showing = (page: Page) => [GOLDEN, ASK, SURVEY].filter((words) => page.words().includes(words));
const tap = async (page: Page, button: string) => {
  await page.tapButton(button);
  await page.wait(1000);
};
const states = (page: Page) => all(page.tree(), (one) => "data-state" in one.attributes && all(one, "article").length > 0).map((one) => one.attributes["data-state"]);
async function scrollPast(page: Page, phone: Phone) {
  for (let post = 0; post < 4; post += 1) {
    phone.scrollThrough();
    await page.wait(1000);
  }
}
const SEEN = { goldenRecordIntro: "seen" };
const iso = (time: number) => new Date(time).toISOString();

let phone: Phone;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FIRST);
  vi.spyOn(console, "error").mockImplementation(() => {});
  signIn({ photo: YOU.photo });
  database.reset();
  phone = newPhone();
  saveSeen.mockReset().mockResolvedValue({ saved: true });
  saveAsk.mockReset().mockResolvedValue({ saved: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the two steps", () => {
  it("shows the golden record, then the ask, then the Feed", async () => {
    const page = await openFeed(phone, { at: FIRST });
    expect(showing(page)).toEqual([GOLDEN]);
    await tap(page, "Next");
    expect(showing(page)).toEqual([ASK]);
    expect(saveAsk).not.toHaveBeenCalled();
    await tap(page, "Maybe later");
    expect(showing(page)).toEqual([]);
    expect(saveSeen).toHaveBeenCalledTimes(1);
    expect(saveAsk).toHaveBeenCalledExactlyOnceWith(iso(FIRST));
  });

  it("goes on to the ask with Esc and the back gesture too, which then mean “Maybe later”", async () => {
    const page = await openFeed(phone);
    await page.goBack();
    expect(showing(page)).toEqual([ASK]);
    await page.goBack();
    expect(showing(page)).toEqual([]);
    expect(saveAsk).toHaveBeenCalledExactlyOnceWith(iso(FIRST));
  });

  it("opens the survey with “Give feedback”", async () => {
    const page = await openFeed(phone);
    await tap(page, "Next");
    await tap(page, "Give feedback");
    expect(showing(page)).toEqual([SURVEY]);
    expect(saveAsk).toHaveBeenCalledExactlyOnceWith(iso(FIRST));
  });

  it("keeps the survey's answers for “Leave feedback” if it's closed by accident", async () => {
    const page = await openFeed(phone, { preferences: SEEN });
    await tap(page, "Give feedback");
    await tap(page, "4");
    const chosen = () => all(page.tree(), (one) => one.attributes["aria-pressed"] === "true" && one.tag === "button").map((one) => wordsOf(one));
    expect(chosen()).toEqual(["4"]);
    await tap(page, "Close");
    expect(showing(page)).toEqual([]);
    await tap(page, "Leave feedback");
    expect(showing(page)).toEqual([SURVEY]);
    expect(chosen()).toEqual(["4"]);
  });

  it("shows only the ask to someone who left after the golden record", async () => {
    expect(showing(await openFeed(phone, { preferences: SEEN }))).toEqual([ASK]);
  });

  it("holds the reveal back until both, and the survey, are closed", async () => {
    const page = await openFeed(phone, { reveal: true });
    for (const button of ["Next", "Give feedback", "Close"]) {
      await scrollPast(page, phone);
      expect(states(page)).toEqual(["sealed", "sealed"]);
      await tap(page, button);
    }
    expect(showing(page)).toEqual([]);
    await scrollPast(page, phone);
    expect(states(page)).toEqual(["shown", "shown"]);
  }, 15_000); // long, so it can pass 5 seconds on a busy computer
});

describe("who sees the ask", () => {
  it("includes people who have sent feedback before", async () => {
    expect(showing(await openFeed(phone, { preferences: SEEN, sent: true }))).toEqual([ASK]);
  });

  it("leaves out accounts made since, who go straight on to the songs", async () => {
    const page = await openFeed(phone, { joined: iso(FIRST + 1000) });
    expect(showing(page)).toEqual([GOLDEN]);
    await tap(page, "Show me the songs");
    expect(showing(page)).toEqual([]);
  });

  it("waits, like the golden record, for someone else's song", async () => {
    expect(showing(await openFeed(newPhone(), { posts: [] }))).toEqual([]);
    expect(showing(await openFeed(newPhone(), { posts: [YOU] }))).toEqual([]);
  });

  it("stays away when the preferences can't be loaded", async () => {
    database.fail("my_preferences");
    expect(showing(await openFeed(phone))).toEqual([]);
  });

  it("comes back once, the next week, unless they've sent some", async () => {
    const preferences = { ...SEEN, feedbackAsk: iso(FIRST) };
    const at = FIRST + WEEK;
    expect(showing(await openFeed(newPhone(), { preferences }))).toEqual([]);
    expect(showing(await openFeed(newPhone(), { at, preferences, sent: true }))).toEqual([]);
    const page = await openFeed(newPhone(), { at, preferences });
    expect(showing(page)).toEqual([ASK]);
    await tap(page, "Maybe later");
    expect(saveAsk).toHaveBeenCalledExactlyOnceWith("done");
  });

  it("still only asks twice when the first answer couldn't be saved", async () => {
    saveAsk.mockResolvedValueOnce({ saved: false });
    await tap(await openFeed(phone, { preferences: SEEN }), "Maybe later");
    await tap(await openFeed(phone, { at: FIRST + WEEK, preferences: SEEN }), "Maybe later");
    expect(saveAsk.mock.calls).toEqual([[iso(FIRST)], ["done"]]);
    expect(showing(await openFeed(phone, { at: FIRST + 2 * WEEK, preferences: SEEN }))).toEqual([]);
  });

  it("doesn't come back after an unsaved answer if they've sent feedback since", async () => {
    saveAsk.mockResolvedValue({ saved: false });
    await tap(await openFeed(phone, { preferences: SEEN }), "Maybe later");
    expect(showing(await openFeed(phone, { at: FIRST + WEEK, preferences: SEEN, sent: true }))).toEqual([]);
  });

  it("is remembered on this device when it can't be saved", async () => {
    saveAsk.mockRejectedValue(new Error("offline"));
    await tap(await openFeed(phone, { preferences: SEEN }), "Maybe later");
    expect(showing(await openFeed(phone, { preferences: SEEN }))).toEqual([]);
    expect(showing(await openFeed(newPhone(), { preferences: SEEN }))).toEqual([ASK]);
  });
});
