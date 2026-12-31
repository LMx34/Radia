// The onboarding tests' kit, on top of ./live-kit.ts: an account (when it was
// made, its preferences, whether it has a pick), Home opened on a pretend
// device, and what a person can do in the walkthrough and the first-song
// question (type in the search, choose a song, write a caption, save).
//
// A test file still swaps React for the live-kit one itself (vi.mock).
import { createElement, Fragment, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, vi } from "vitest";
import { FirstRunSetup } from "@/features/first-run/setup";
import type { SongSummary } from "@/lib/music/service";
import { event, forgetUnmounted, resetHooks, words, type Found } from "../posts/hooks-kit";
import { fake } from "../support/fake-supabase";
import { mount, savedPreferences, saves } from "./live-kit";

export const NOW = Date.parse("2027-01-01T02:00:00Z"); // Friday 1 January, noon in Brisbane
export const REVEAL = Date.parse("2027-01-03T03:00:00Z"); // Sunday 3 January, 1pm in Brisbane
export const NEW = "2027-01-01T01:55:00.123456+00:00";
export const OLD = "2026-12-20T01:00:00+00:00";

export const ANDROID =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
// A computer that already has notifications, so the setup has no step to show.
export const READY = { permission: "granted", subscribed: true } as const;

const DOWN = { code: "XX000", message: "down" };

// What the database says about the account. `pick` is whether it has one for
// the upcoming reveal, or null when that can't be read.
export function account({
  createdAt = NEW,
  preferences = {},
  pick = false,
}: { createdAt?: string; preferences?: Record<string, unknown>; pick?: boolean | null } = {}) {
  fake().answer("table:profiles", { data: { id: "me", created_at: createdAt } });
  savedPreferences(preferences);
  if (pick === null) fake().answer("table:picks", { error: DOWN });
  else fake().answer("table:picks", pick ? { data: { id: "p1", spotify_track_id: "T9" }, count: 1 } : { data: null, count: 0 });
}

// The onboarding progress saved so far, in order.
export const progressSaved = () => saves().filter(([key]) => key === "onboarding").map(([, value]) => value);

// What's been saved is what the account now holds, as next time Radia opens.
export function keepProgress() {
  savedPreferences(Object.fromEntries(saves()));
}

// Words as read, without the gap a tag leaves before punctuation.
const tidy = (text: string) => text.replace(/ ([.,?:!])/g, "$1");
const wordsIn = (found: Found) => words(renderToStaticMarkup(found.props.children));

type Props = { force?: boolean; onClose?: () => void };

// Opens Home: a fresh setup, on the device as it now is.
export async function openHome(props: Props = {}) {
  resetHooks();
  forgetUnmounted(); // a screen that goes away and comes back starts afresh, as in React
  // The page's own `tap` waits for whatever it starts, so anything else a
  // person does goes through this extra button.
  let doing: () => void = () => {};
  const page = await mount(
    createElement(
      Fragment,
      null,
      createElement(FirstRunSetup as ComponentType<Props>, props),
      createElement("button", { onClick: () => doing() }, "(test)"),
    ),
  );
  const act = (what: () => void) => {
    doing = what;
    return page.tap("(test)");
  };
  const all = (type: string) => page.all((found) => found.type === type);
  const searchBox = () => {
    const box = page.all((found) => found.type === "input" && found.props.type === "search")[0];
    expect(box, "the song search box").toBeDefined();
    return box;
  };
  const captionBox = () => {
    const box = page.all((found) => found.props.name === "caption")[0];
    expect(box, "the caption box").toBeDefined();
    return box;
  };
  const result = (title: string) =>
    all("button").find((found) => !found.props["aria-label"] && wordsIn(found).includes(title));

  return {
    ...page,
    text: () => tidy(page.text()),
    // The step showing: "walkthrough", "first-song", "notifications", "home-screen" or null.
    step: () => (all("dialog")[0]?.props["data-setup-step"] as string | undefined) ?? null,
    // Every walkthrough card on the page, e.g. ["1"].
    cards: () => page.all((found) => "data-walkthrough-card" in found.props).map((found) => String(found.props["data-walkthrough-card"])),
    searched: () => searchBox().props.value,
    caption: () => captionBox().props.value,
    // A search result's words, or null if it isn't there.
    result: (title: string) => {
      const found = result(title);
      return found ? wordsIn(found) : null;
    },
    hasPreview: (title: string) =>
      all("button").some((found) => /preview/i.test(String(found.props["aria-label"])) && String(found.props["aria-label"]).includes(title)),
    async search(term: string) {
      const change = searchBox().props.onChange as (e: unknown) => void;
      await act(() => change(event({ target: { value: term }, currentTarget: { value: term } })));
    },
    async choose(title: string) {
      const found = result(title);
      expect(found, `“${title}” in the results`).toBeDefined();
      await act(() => (found?.props.onClick as (e: unknown) => void)(event()));
    },
    async writeCaption(caption: string) {
      const change = captionBox().props.onChange as (e: unknown) => void;
      await act(() => change(event({ target: { value: caption }, currentTarget: { value: caption } })));
    },
    // Taps "Save pick", sending what the form holds.
    async save() {
      expect(page.has("Save pick"), "the “Save pick” button").toBe(true);
      const action = all("form")[0]?.props.action;
      if (typeof action !== "function") return page.tap("Save pick");
      const data = new FormData();
      for (const field of page.all((one) => ["input", "textarea"].includes(one.type) && Boolean(one.props.name))) {
        data.set(String(field.props.name), String(field.props.value ?? ""));
      }
      await act(() => action(data));
    },
  };
}

export type Home = Awaited<ReturnType<typeof openHome>>;

// Opens Home and checks the walkthrough is showing, from its first card.
export async function openWalkthrough() {
  const page = await openHome();
  expect(page.step()).toBe("walkthrough");
  expect(page.cards()).toEqual(["1"]);
  return page;
}

// Goes from the first card to `card` with "Next".
export async function goToCard(page: Home, card: number) {
  for (let at = 1; at < card; at += 1) await page.tap("Next");
  expect(page.cards()).toEqual([String(card)]);
}

export const SONGS: SongSummary[] = [
  { id: "T1", title: "Paper Lanterns", artists: "The Made Ups", album: "Dusk", coverSmallUrl: null, explicit: true },
  { id: "T2", title: "Slow Ferry", artists: "Nobody Real", album: "Tides", coverSmallUrl: null, explicit: false },
];

// The song search answers with SONGS, and nothing else reaches the network.
// The search's short pause after typing passes at once, so no test waits.
export function searchAnswers() {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (address: string) => {
      const url = new URL(address, "https://radia.test");
      if (url.pathname !== "/api/search") return new Response(null, { status: 204 });
      asked.push(url.searchParams.get("q") ?? "");
      return Response.json({ tracks: SONGS });
    }),
  );
  const real = globalThis.setTimeout;
  vi.stubGlobal("setTimeout", (run: () => void) => real(run, 0));
  return asked;
}
