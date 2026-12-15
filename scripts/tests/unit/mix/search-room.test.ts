// Room for the Midweek Mix's search results above a phone's keyboard
// (Lewis, 15 December 2026: you couldn't see the results while typing).
// On a phone, while you search, the pinned prompt, the "have answered" line
// and the caption and Submit step aside, so the search box sits under the top
// bar and about four results show. Nothing comes back until the search is
// settled (you chose a song, or the keyboard went with one still chosen), as
// tapping a result takes the keyboard away before the tap lands: anything
// moving then would make the tap miss the song.
//
// searchMakesRoom in src/features/mix/search-room.ts decides; the panel's
// markup is checked for how it starts (nothing focused yet). Focusing,
// typing, tapping and keeping the chosen song in view are checked by hand in
// a browser.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LoadedMix } from "@/features/mix/load";
import { MixPanel } from "@/features/mix/panel";
import { searchMakesRoom } from "@/features/mix/search-room";
import { answerer, PROMPT, WEDNESDAY_NOON } from "./answer-kit";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/mix",
  useSearchParams: () => new URLSearchParams(),
}));

describe("searchMakesRoom", () => {
  const room = (phone: boolean, focused: boolean, query: string, settled: boolean) =>
    searchMakesRoom({ phone, focused, query, settled });

  it("never on a computer, whatever you're doing", () => {
    for (const focused of [false, true]) {
      for (const query of ["", "olivia"]) {
        for (const settled of [false, true]) {
          expect(room(false, focused, query, settled), `focused ${focused}, "${query}", settled ${settled}`).toBe(false);
        }
      }
    }
  });

  it("not on a phone before you search", () => {
    expect(room(true, false, "", false)).toBe(false);
    expect(room(true, false, "", true)).toBe(false);
  });

  it("on a phone while the search box has the keyboard, even with a song chosen", () => {
    expect(room(true, true, "", false)).toBe(true);
    expect(room(true, true, "olivia", false)).toBe(true);
    expect(room(true, true, "olivia", true)).toBe(true);
  });

  // The moment between the keyboard going and the tap landing on a result,
  // or browsing the results with the keyboard put away.
  it("on a phone when the keyboard goes before the search is settled", () => {
    expect(room(true, false, "olivia", false)).toBe(true);
  });

  it("no longer once the search is settled (a song chosen)", () => {
    expect(room(true, false, "olivia", true)).toBe(false);
  });

  it("counts a box holding only spaces as empty", () => {
    expect(room(true, false, "   ", false)).toBe(false);
  });
});

describe("the answering view as it opens", () => {
  const mix: LoadedMix = {
    status: "ready",
    prompt: PROMPT,
    answer: null,
    answerers: [answerer(1, "Alex")],
    now: WEDNESDAY_NOON,
  };
  const markup = renderToStaticMarkup(createElement(MixPanel, { mix }));
  const promptCard = markup.match(/<section[^>]*data-part="prompt"[^>]*>/)?.[0];

  it("still pins the prompt above the scrolling part, where swiping down on it closes the pop-out", () => {
    expect(promptCard, "the prompt card").toBeDefined();
    expect(promptCard).toContain("data-drag-handle");
    const promptAt = markup.indexOf('data-part="prompt"');
    const scrollAt = markup.indexOf("data-pull-scroll");
    expect(scrollAt).toBeGreaterThan(-1);
    expect(promptAt).toBeLessThan(scrollAt);
  });

  // The pop-out's data-keyboard mark is also set by pinch-zooming (it means
  // the visible part of the screen shrank), so the prompt never hides on it.
  it("never hides the prompt on the pop-out's keyboard mark, which zooming also sets", () => {
    expect(promptCard).not.toMatch(/data-\[keyboard\]/);
  });

  it("shows who has answered, the search, then the caption and Submit", () => {
    const at = (text: string) => markup.indexOf(text);
    expect(at("Alex has answered.")).toBeGreaterThan(at('data-part="prompt"'));
    expect(at('type="search"')).toBeGreaterThan(at("Alex has answered."));
    expect(at('id="mix-caption"')).toBeGreaterThan(at('type="search"'));
  });
});
