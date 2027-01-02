// When the Feed's notifications pills show, and what "Already done" does, on
// the real Feed (src/app/(app)/feed/page.tsx) with 10 posts, so 2 pills, and a
// pretend device (./live-kit.ts). They show only once this device is known to
// have notifications off or blocked, or to need the Home Screen app first, and
// never once the account's answer is "declined". "Already done" checks the
// device: on hides every pill at once, and anything else leaves them, saying
// so. Turning notifications on in the setup hides them all too.
import { createElement, Fragment, isValidElement, type ComponentType, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetHooks } from "../posts/hooks-kit";
import { fake } from "../support/fake-supabase";
import { device, IPHONE, mount, savedPreferences, saves } from "./live-kit";

vi.mock("react", async (original) => (await import("./live-kit")).withLiveHooks(await original()));
vi.mock("react/jsx-runtime", async (original) => (await import("./live-kit")).withClassComponents(await original()));
vi.mock("react/jsx-dev-runtime", async (original) => (await import("./live-kit")).withClassComponents(await original()));
vi.mock("next/font/google", () => ({ Bebas_Neue: () => ({ className: "bebas", style: {} }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({ default: () => null }));
// The Feed around the pills: its posts are blank, and its counts are empty.
vi.mock("@/features/posts/card", () => ({ PostCard: () => null }));
vi.mock("@/features/reveal/refresh-at", () => ({ RefreshAt: () => null }));
vi.mock("@/features/navigation/feed-place-keeper", () => ({ FeedPlaceKeeper: () => null }));
vi.mock("@/features/people/shared-groups", () => ({ getSharedGroupsByPerson: async () => new Map() }));
vi.mock("@/features/streaks/streaks", () => ({ getStreaks: async () => new Map() }));
vi.mock("@/features/posts/load-song-counts", () => ({ getSongCounts: async () => new Map() }));
vi.mock("@/features/posts/load-listen-counts", () => ({ getListenCounts: async () => new Map() }));
vi.mock("@/features/feedback/shared-survey", () => ({ SharedFeedbackSurvey: ({ children }: { children: unknown }) => children }));
vi.mock("@/features/feedback/ask-gate", () => ({ FeedbackAskGate: ({ children }: { children: unknown }) => children }));

const NOT_ON = "They’re not on for this device yet";
const PILL = "Never miss the reveal";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  savedPreferences({});
});

const POSTS = Array.from({ length: 10 }, (_, index) => ({
  id: `pick-${index}`,
  user_id: `person-${index}`,
  track_name: "Song",
  artist_name: "Artist",
  album_name: "Album",
  album_art_url: null,
  album_colour: null,
  spotify_url: "https://open.spotify.com/track/x",
  preview_url: null,
  music: null,
  caption: null,
  author: { display_name: "Sam", avatar_url: null },
  likes: [],
  comments: [],
}));

// The page's own <Feed>, which loads the posts and places the pills.
function feedIn(node: unknown): ReactElement | null {
  if (Array.isArray(node)) return node.map(feedIn).find(Boolean) ?? null;
  if (!isValidElement<{ children?: ReactNode }>(node)) return null;
  return typeof node.type === "function" && node.type.name === "Feed" ? node : feedIn(node.props.children);
}

// The Feed with two pills, freshly loaded (so nothing is remembered from
// before). With `setup`, the first-run setup is open over it, as a tap on a
// pill opens it.
async function openFeed({ reveal = false, setup = false } = {}) {
  vi.resetModules();
  resetHooks();
  fake().answer("table:picks", { data: POSTS });
  const { default: FeedPage } = await import("@/app/(app)/feed/page");
  const { FirstRunSetup } = await import("@/features/first-run/setup");
  const feed = feedIn(FeedPage({ searchParams: Promise.resolve(reveal ? { reveal: "1" } : {}) } as never));
  if (!feed) throw new Error("Couldn't find <Feed> in the Feed's page.");
  const loaded = await (feed.type as (props: unknown) => Promise<ReactNode>)(feed.props);
  const page = await mount(
    createElement(Fragment, null, loaded, setup ? createElement(FirstRunSetup as ComponentType<{ force: boolean }>, { force: true }) : null),
  );
  return { ...page, pills: () => page.text().split(PILL).length - 1 };
}

async function pillsOn(phone: Parameters<typeof device>[0], feed?: { reveal?: boolean }) {
  device(phone);
  return (await openFeed(feed)).pills();
}

const ON = { permission: "granted", subscribed: true } as const;

describe("where the Feed's pills show", () => {
  it("shows them where notifications are off or blocked, and not where they’re on", async () => {
    expect(await pillsOn({})).toBe(2);
    expect(await pillsOn({ permission: "denied" })).toBe(2);
    expect(await pillsOn({ userAgent: IPHONE, homeScreen: true })).toBe(2);
    expect(await pillsOn(ON)).toBe(0);
  });

  it("shows them in an iPhone browser that needs the Home Screen app first, but not where notifications can’t work", async () => {
    expect(await pillsOn({ userAgent: IPHONE, canNotify: false })).toBe(2);
    expect(await pillsOn({ canNotify: false }), "a browser without notifications").toBe(0);
    expect(await pillsOn({ userAgent: IPHONE, homeScreen: true, canNotify: false }), "an iPhone that’s too old").toBe(0);
  });

  it("hides them once the account’s answer is declined, but not for on, later or an answer from before the reset", async () => {
    for (const [preferences, pills] of [
      [{ notificationsAnswer: "declined" }, 0],
      [{ notificationsAnswer: "on" }, 2],
      [{ notificationsAnswer: "later" }, 2],
      [{ notificationsPill: "confirmed", notificationsSetup: "declined" }, 2],
    ] as const) {
      savedPreferences(preferences);
      expect(await pillsOn({}), JSON.stringify(preferences)).toBe(pills);
    }
  });

  it("shows nothing while the device is still being checked", async () => {
    device();
    const page = await openFeed();
    expect(page.first).not.toContain(PILL);
    expect(page.pills()).toBe(2);
  });

  it("still hides them while the reveal plays", async () => {
    expect(await pillsOn({}, { reveal: true })).toBe(0);
    expect(await pillsOn({}, { reveal: false })).toBe(2);
    expect(await pillsOn(ON, { reveal: false })).toBe(0);
  });
});

describe("Already done on a pill", () => {
  it("saves on and hides every pill at once when this device has them on", async () => {
    const phone = device();
    const page = await openFeed();
    expect(page.pills()).toBe(2);
    Object.assign(phone, ON);
    await page.tap("Already done");
    expect(saves()).toEqual([["notificationsAnswer", "on"]]);
    expect(page.pills()).toBe(0);
  });

  it("saves nothing, keeps the pills and says so when they’re not on", async () => {
    for (const phone of [{}, { permission: "denied" }, { userAgent: IPHONE, canNotify: false }] as const) {
      device(phone);
      const page = await openFeed();
      expect(page.text()).not.toContain(NOT_ON);
      await page.tap("Already done");
      expect(page.text()).toContain(NOT_ON);
      expect(page.pills()).toBe(2);
    }
    expect(saves()).toEqual([]);
  });

  it("treats a device whose state can’t be read as not on", async () => {
    const phone = device();
    const page = await openFeed();
    phone.unreadable = true;
    await page.tap("Already done");
    expect(page.text()).toContain(NOT_ON);
    expect(page.pills()).toBe(2);
    expect(saves()).toEqual([]);
  });

  it("hides them without an error even if the answer can’t be saved", async () => {
    fake().answer("rpc:set_my_preference", { error: { code: "XX000", message: "down" } });
    const phone = device();
    const page = await openFeed();
    Object.assign(phone, ON);
    await page.tap("Already done");
    expect(saves()).toEqual([["notificationsAnswer", "on"]]);
    expect(page.pills()).toBe(0);
    expect(page.text()).not.toMatch(/couldn’t|didn’t save|try again/i);
  });
});

describe("the setup open over the Feed", () => {
  it("hides every pill once notifications are turned on there", async () => {
    device();
    const page = await openFeed({ setup: true });
    expect(page.pills()).toBe(2);
    await page.tap("Turn on notifications");
    expect(page.text()).toContain("You’re all set");
    expect(page.pills()).toBe(0);
    expect(saves()).toEqual([["notificationsAnswer", "on"]]);
  });

  it("hides every pill for I’ve already done this when this device has them on, and none when it doesn’t", async () => {
    const phone = device();
    const page = await openFeed({ setup: true });
    await page.tap("I’ve already done this");
    expect(page.pills()).toBe(2);
    expect(saves()).toEqual([]);
    Object.assign(phone, ON);
    await page.tap("I’ve already done this");
    expect(page.pills()).toBe(0);
    expect(saves()).toEqual([["notificationsAnswer", "on"]]);
  });
});
