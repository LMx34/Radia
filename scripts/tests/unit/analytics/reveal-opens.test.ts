// Telling the server someone opened a reveal, for the admin centre's reveal
// open rate:
// - recordRevealOpen (src/features/analytics/reveal-opens.ts) sends one
//   keepalive POST /api/reveal-opens with {"revealAt": <ms>}, doesn't wait for
//   it and never throws;
// - the Feed (src/app/(app)/feed/page.tsx) sends it when it shows a reveal's
//   picks, however you got there, and not when there's nothing to show.
//
// There's no browser here: the Feed is rendered to markup with React's
// effects collected instead of run, then each effect is run once, as when the
// Feed first appears. Effects that need more of a browser fail quietly and
// are ignored; only what was sent to /api/reveal-opens is checked.
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordRevealOpen } from "@/features/analytics/reveal-opens";
import { fake } from "../support/fake-supabase";

const effects = vi.hoisted(() => [] as (() => unknown)[]);
vi.mock("react", async (importOriginal) => {
  const original = await importOriginal<typeof import("react")>();
  const collect = (effect: () => unknown) => {
    effects.push(effect);
  };
  return { ...original, useEffect: collect, useLayoutEffect: collect };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/feed",
  useSearchParams: () => new URLSearchParams(),
  redirect: (url: string) => {
    throw new Error(`Redirected to ${url}`);
  },
}));
vi.mock("next/link", async () => {
  const { createElement: make } = await import("react");
  return { default: ({ href, children }: { href: string; children: ReactNode }) => make("a", { href }, children) };
});
// Parts of the Feed that have nothing to do with opening the reveal.
vi.mock("@/features/posts/card", () => ({ PostCard: () => null }));
vi.mock("@/features/first-run/feed-pill-slot", () => ({ FeedNotificationsPill: () => null }));

// Thursday 24 December 2026, 3pm in Brisbane: the last reveal was Sunday 20 December.
const NOW = new Date("2026-12-24T05:00:00.000Z");
const REVEAL = Date.parse("2026-12-20T03:00:00.000Z");

type Sent = { path: string; method: string; keepalive: boolean; body: unknown };
const OPEN: Sent = { path: "/api/reveal-opens", method: "POST", keepalive: true, body: { revealAt: REVEAL } };

let sent: Sent[];
let answer: () => Promise<Response>;

beforeEach(() => {
  sent = [];
  effects.length = 0;
  answer = () => Promise.resolve(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", (input: unknown, init: RequestInit = {}) => {
    sent.push({
      path: new URL(String(input), "https://radia.test").pathname,
      method: init.method ?? "GET",
      keepalive: init.keepalive === true,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    });
    return answer();
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("recordRevealOpen", () => {
  it("sends one keepalive POST with the reveal's time, returning straight away without waiting", () => {
    answer = () => new Promise<Response>(() => {});
    expect((recordRevealOpen as (revealAt: number) => unknown)(REVEAL)).toBeUndefined();
    expect(sent).toEqual([OPEN]);
  });

  it.each<[string, () => Promise<Response>]>([
    ["the request fails", () => Promise.reject(new TypeError("Failed to fetch"))],
    [
      "fetch throws straight away",
      () => {
        throw new TypeError("fetch is broken");
      },
    ],
    ["the server answers with an error", () => Promise.resolve(Response.json({ error: "Please log in again." }, { status: 401 }))],
  ])("never throws, or leaves a rejection unhandled, when %s", async (_what, failure) => {
    const problems: unknown[] = [];
    const onUnhandled = (reason: unknown) => problems.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      answer = failure;
      try {
        recordRevealOpen(REVEAL);
      } catch (error) {
        problems.push(error);
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(sent).toEqual([OPEN]);
      expect(problems).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});

const PICK = {
  id: "33333333-3333-4333-8333-333333333333",
  user_id: "22222222-2222-4222-8222-222222222222",
  reveal_at: new Date(REVEAL).toISOString(),
  track_name: "Mr. Brightside",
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
};

type Props = Record<string, unknown> & { children?: ReactNode };

function findFeed(node: ReactNode): ReactElement<Props> | undefined {
  if (Array.isArray(node)) return node.map(findFeed).find(Boolean);
  if (!isValidElement<Props>(node)) return undefined;
  if (typeof node.type === "function" && node.type.name === "Feed") return node;
  return findFeed(node.props.children);
}

// Opens the Feed at an address like "/feed?reveal=1" and gives what it sent
// to /api/reveal-opens.
async function openFeed(search: { reveal?: string }, picks: unknown[]): Promise<Sent[]> {
  sent = [];
  effects.length = 0;
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  fake().answer("table:picks", { data: picks });
  const { default: FeedPage } = await import("@/app/(app)/feed/page");
  const feed = findFeed(FeedPage({ searchParams: Promise.resolve(search) } as never) as ReactNode);
  if (!feed) throw new Error("Test set-up: the Feed page has no Feed in it.");
  const loaded = await (feed.type as (props: Props) => Promise<ReactNode>)(feed.props);
  renderToStaticMarkup(createElement("div", null, loaded));
  for (const effect of effects.splice(0)) {
    try {
      effect();
    } catch {
      // Needs a browser: not what's being checked here.
    }
  }
  return sent.filter((one) => one.path === OPEN.path);
}

describe("opening the Feed", () => {
  it.each([
    ["from the Feed tab", {}],
    ["from 'See the reveal' or the notification", { reveal: "1" }],
  ])("tells the server the reveal was opened: %s", async (_how, search) => {
    expect(await openFeed(search, [PICK])).toEqual([OPEN]);
  });

  it("tells the server only when the Feed has picks to show", async () => {
    expect([await openFeed({}, []), await openFeed({}, [PICK])]).toEqual([[], [OPEN]]);
  });
});
