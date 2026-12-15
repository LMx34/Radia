// Room for the Midweek Mix's search results above a phone's keyboard
// (Lewis, 15 December 2026: you couldn't see the results while typing).
// On a phone, while you search, the pinned prompt, the "have answered" line
// and the caption and Submit step aside, so the search box sits under the top
// bar and about four results show. Nothing comes back until the search is
// settled (you chose a song, or the keyboard went with one still chosen), as
// tapping a result takes the keyboard away before the tap lands: anything
// moving then would make the tap miss the song.
//
// answeringLayout in src/features/mix/search-room.ts decides; the panel's
// markup is checked for how it starts (nothing focused yet). Focusing,
// typing and tapping are checked by hand in a browser.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LoadedMix } from "@/features/mix/load";
import { MixPanel } from "@/features/mix/panel";
import { answeringLayout } from "@/features/mix/search-room";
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

describe("answeringLayout", () => {
  const layout = (phone: boolean, focused: boolean, query: string, settled: boolean) =>
    answeringLayout({ phone, focused, query, settled });
  const ALL = { showPrompt: true, showAnswerers: true, showForm: true };
  const NONE = { showPrompt: false, showAnswerers: false, showForm: false };

  it("on a computer, keeps everything in place whatever you're doing", () => {
    for (const focused of [false, true]) {
      for (const query of ["", "olivia"]) {
        for (const settled of [false, true]) {
          expect(layout(false, focused, query, settled), `focused ${focused}, "${query}", settled ${settled}`).toEqual(ALL);
        }
      }
    }
  });

  it("on a phone, before you search, keeps everything in place", () => {
    expect(layout(true, false, "", false)).toEqual(ALL);
    expect(layout(true, false, "", true)).toEqual(ALL);
  });

  it("on a phone, moves everything aside while the search box has the keyboard, even with a song chosen", () => {
    expect(layout(true, true, "", false)).toEqual(NONE);
    expect(layout(true, true, "olivia", false)).toEqual(NONE);
    expect(layout(true, true, "olivia", true)).toEqual(NONE);
  });

  // The moment between the keyboard going and the tap landing on a result,
  // or browsing the results with the keyboard put away.
  it("on a phone, keeps everything aside when the keyboard goes before the search is settled", () => {
    expect(layout(true, false, "olivia", false)).toEqual(NONE);
  });

  // Who has answered stays aside, so the songs don't move down: the chosen
  // one stays where you tapped it.
  it("on a phone, once a song is chosen, brings back the prompt and the caption and Submit, but not who has answered", () => {
    expect(layout(true, false, "olivia", true)).toEqual({ showPrompt: true, showAnswerers: false, showForm: true });
  });

  it("counts a box holding only spaces as empty", () => {
    expect(layout(true, false, "   ", false)).toEqual(ALL);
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

  // The pop-out is marked data-keyboard while a phone's keyboard is up, so
  // the prompt waits for the keyboard to go before coming back, and makes
  // room while you type a caption.
  it("hides the prompt while a phone's keyboard is up", () => {
    expect(promptCard).toMatch(/class="[^"]*\bgroup-data-\[keyboard\]\/popout:hidden\b/);
  });

  it("shows who has answered, the search, then the caption and Submit", () => {
    const at = (text: string) => markup.indexOf(text);
    expect(at("Alex has answered.")).toBeGreaterThan(at('data-part="prompt"'));
    expect(at('type="search"')).toBeGreaterThan(at("Alex has answered."));
    expect(at('id="mix-caption"')).toBeGreaterThan(at('type="search"'));
  });
});
