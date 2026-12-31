// Where "Leave feedback" shows: Home (src/app/(app)/page.tsx), the Feed
// (feed/page.tsx) and Settings (settings/page.tsx), and FeedbackPrompt
// (src/features/feedback/prompt.tsx), which hides it on Home and the Feed once
// someone has sent feedback. The pages' other parts are plain stand-ins.
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SECONDARY_BUTTON } from "@/components/buttons";
import { FeedbackButton } from "@/features/feedback/button";
import { FeedbackPrompt } from "@/features/feedback/prompt";
import { drawPage } from "../admin/draw-page";
import { all, hasClass, wordsOf, type Node } from "../admin/outline";
import { fake } from "../support/fake-supabase";

vi.mock("next/link", async () => ({ default: (await import("../reactions/stand-ins")).Link }));
vi.mock("next/image", async () => ({ default: (await import("../reactions/stand-ins")).Picture }));
vi.mock("next/navigation", async () => (await import("../reactions/stand-ins")).navigation);
vi.mock("@/components/pull-to-refresh", () => ({ PullToRefresh: () => null }));
vi.mock("@/features/festive/backdrop", () => ({ FestiveBackdrop: () => null }));
vi.mock("@/features/first-friends/card", () => ({ FirstFriends: () => null }));
// Home's.
vi.mock("@/features/navigation/home-header", () => ({ HomeHeader: () => null }));
vi.mock("@/features/first-run/setup", () => ({ FirstRunSetup: () => null }));
vi.mock("@/features/lock-ins/friends-line", () => ({ FriendsLockedIn: () => null }));
vi.mock("@/features/reveal/banner", () => ({ RevealBanner: () => null }));
vi.mock("@/features/stereo/stereo", () => ({ Stereo: () => null }));
vi.mock("@/features/stereo/countdown", () => ({ Countdown: () => null, CountdownFace: () => null }));
// The Feed's.
vi.mock("@/features/mix/feed-bar", () => ({ FeedMixBar: () => null }));
vi.mock("@/features/suggestions/section", () => ({ FeedSuggestions: () => null }));
vi.mock("@/features/first-run/feed-pill-slot", () => ({ FeedNotificationsPill: () => null }));
vi.mock("@/features/navigation/feed-place-keeper", () => ({ FeedPlaceKeeper: () => null }));
vi.mock("@/features/reveal/refresh-at", () => ({ RefreshAt: () => null }));
vi.mock("@/features/reveal/sequence", () => ({ RevealSequence: ({ children }: { children: unknown }) => children, NothingToReveal: () => null }));
vi.mock("@/features/posts/card", () => ({ PostCard: ({ post }: { post: { trackName: string } }) => createElement("article", null, post.trackName) }));
// Settings'.
vi.mock("@/features/navigation/back-link", () => ({ BackLink: () => null }));
vi.mock("@/features/settings/photo-form", () => ({ PhotoForm: () => null }));
vi.mock("@/features/settings/name-form", () => ({ NameForm: () => null }));
vi.mock("@/features/notifications/settings", () => ({ NotificationSettings: () => null }));

const { default: HomePage } = await import("@/app/(app)/page");
const { default: FeedPage } = await import("@/app/(app)/feed/page");
const { default: SettingsPage } = await import("@/app/(app)/settings/page");

const LABEL = "Leave feedback";
const SENT = "rpc:has_sent_feedback";
const buttons = (page: Node) => all(page, (one) => one.tag === "button" && wordsOf(one) === LABEL);

// The one button on a page, in the dark red look (button.test.ts checks what
// that look is), not the plain one Settings has.
async function expectRedButton(page: Node) {
  const [red] = buttons(await drawPage(() => createElement(FeedbackButton, { look: "prompt" })));
  const found = buttons(page);
  expect(found).toHaveLength(1);
  expect(found[0]!.attributes.class).toBe(red?.attributes.class);
  expect(SECONDARY_BUTTON.split(" ").filter((name) => !hasClass(found[0]!, name))).not.toEqual([]);
}

const pick = (id: string, title: string) => ({
  id,
  user_id: "22222222-2222-4222-8222-222222222222",
  created_at: "2026-12-18T03:00:00+00:00",
  reveal_at: "2026-12-20T03:00:00+00:00",
  track_name: title,
  artist_name: "The Killers",
  album_name: "Hot Fuss",
  album_art_url: null,
  album_colour: null,
  spotify_url: "https://open.spotify.com/track/x",
  preview_url: null,
  music: null,
  caption: null,
  author: { display_name: "Sam", avatar_url: null },
  likes: [],
  comments: [],
});
const PICKS = [pick("33333333-3333-4333-8333-333333333333", "Mr. Brightside"), pick("44444444-4444-4444-8444-444444444444", "Nightcall")];

const hasSent = (sent: boolean) => fake().answer(SENT, { data: sent });
const cantTell = () => fake().answer(SENT, { error: { code: "XX000", message: "down" } });

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-12-22T02:00:00Z"), toFake: ["Date"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  hasSent(false);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("FeedbackPrompt", () => {
  it("shows the red button to someone who hasn't sent feedback, and nothing to someone who has", async () => {
    await expectRedButton(await drawPage(FeedbackPrompt));
    hasSent(true);
    expect((await drawPage(FeedbackPrompt)).children).toEqual([]);
  });

  it("shows nothing when Radia can't tell whether they have", async () => {
    expect(buttons(await drawPage(FeedbackPrompt))).toHaveLength(1);
    cantTell();
    expect((await drawPage(FeedbackPrompt)).children).toEqual([]);
  });
});

describe("Home", () => {
  it("has the red button under Change song when a song is picked", async () => {
    fake().answer("table:picks", { data: PICKS[0] });
    const page = await drawPage(HomePage);
    await expectRedButton(page);
    expect(wordsOf(page)).toContain(`Change song ${LABEL}`);
  });

  it("has the red button under the card when no song is picked", async () => {
    const page = await drawPage(HomePage);
    await expectRedButton(page);
    expect(wordsOf(page)).toContain(`Pick a song ${LABEL}`);
    const [card] = all(page, "section").filter((one) => wordsOf(one).includes("No song picked yet"));
    expect(card).toBeDefined();
    expect(buttons(card!)).toEqual([]);
  });

  it("hides it, and nothing else, once they've sent feedback or if Radia can't tell", async () => {
    fake().answer("table:picks", { data: PICKS[0] });
    const before = wordsOf(await drawPage(HomePage));
    expect(before).toContain(LABEL);
    for (const hide of [() => hasSent(true), cantTell]) {
      hide();
      const page = await drawPage(HomePage);
      expect(buttons(page)).toEqual([]);
      expect(wordsOf(page)).toBe(before.replace(LABEL, "").replace(/\s+/g, " ").trim());
    }
  });
});

describe("the Feed", () => {
  it("has the red button directly under the picks count, above the posts", async () => {
    fake().answer("table:picks", { data: PICKS });
    const page = await drawPage(FeedPage);
    await expectRedButton(page);
    const words = wordsOf(page);
    expect(words).toContain(`2 picks ${LABEL}`);
    expect(words.indexOf(LABEL)).toBeLessThan(words.indexOf("Mr. Brightside"));
  });

  it("has no button when there are no posts", async () => {
    fake().answer("table:picks", { data: [PICKS[0]] });
    expect(wordsOf(await drawPage(FeedPage))).toContain(`1 pick ${LABEL}`);
    fake().answer("table:picks", { data: [] });
    const empty = await drawPage(FeedPage);
    expect(wordsOf(empty)).toContain("Pick your song");
    expect(buttons(empty)).toEqual([]);
  });

  it("hides it, and nothing else, once they've sent feedback or if Radia can't tell", async () => {
    fake().answer("table:picks", { data: PICKS });
    const before = wordsOf(await drawPage(FeedPage));
    expect(before).toContain(LABEL);
    for (const hide of [() => hasSent(true), cantTell]) {
      hide();
      const page = await drawPage(FeedPage);
      expect(buttons(page)).toEqual([]);
      expect(wordsOf(page)).toBe(before.replace(LABEL, "").replace(/\s+/g, " ").trim());
    }
  });
});

describe("Settings", () => {
  it.each<[string, () => unknown]>([
    ["someone who hasn't sent any", () => hasSent(false)],
    ["someone who has", () => hasSent(true)],
    ["someone Radia can't tell about", cantTell],
  ])("has a Feedback card with a plain Leave feedback button for %s", async (_who, set) => {
    set();
    const cards = all(await drawPage(SettingsPage), "section").filter((one) => wordsOf(all(one, "h2")[0] ?? "") === "Feedback");
    expect(cards).toHaveLength(1);
    const [button, ...others] = buttons(cards[0]!);
    expect(button).toBeDefined();
    expect(others).toEqual([]);
    expect(SECONDARY_BUTTON.split(" ").filter((name) => !hasClass(button!, name))).toEqual([]);
  });
});
