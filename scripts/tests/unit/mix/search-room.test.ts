// Room for the Midweek Mix's search results above a phone's keyboard
// (Lewis, 15 December 2026: you couldn't see the results while typing).
// On a phone, while you search, the pinned prompt and the "have answered"
// line step aside so the search box sits under the top bar, and the caption
// and Submit step aside until you've chosen a song. answeringLayout in
// src/features/mix/search-room.ts decides; the panel's markup is checked for
// how it starts (nothing focused yet). Focusing and typing are checked by
// hand in a browser.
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
  const layout = (phone: boolean, focused: boolean, query: string, chosen = false) =>
    answeringLayout({ phone, focused, query, chosen });
  const ALL = { showTop: true, showForm: true };
  const NONE = { showTop: false, showForm: false };

  it("on a computer, keeps everything in place whatever you're doing", () => {
    for (const focused of [false, true]) {
      for (const query of ["", "olivia"]) {
        for (const chosen of [false, true]) {
          expect(layout(false, focused, query, chosen), `focused ${focused}, "${query}", chosen ${chosen}`).toEqual(ALL);
        }
      }
    }
  });

  it("on a phone, before you search, keeps everything in place", () => {
    expect(layout(true, false, "")).toEqual(ALL);
  });

  it("on a phone, while the search box has the keyboard, moves the top and the caption and Submit aside", () => {
    expect(layout(true, true, "")).toEqual(NONE);
    expect(layout(true, true, "olivia")).toEqual(NONE);
    expect(layout(true, true, "olivia", true)).toEqual(NONE);
  });

  // Tapping a result takes the keyboard away before the tap lands. If the
  // top came back then, the results would jump down under your finger; if
  // the caption and Submit did, they'd cover the lower results. Either way
  // the tap would miss the song.
  it("on a phone, keeps both aside when the keyboard goes with words in the box and no song chosen", () => {
    expect(layout(true, false, "olivia")).toEqual(NONE);
  });

  it("on a phone, brings back the caption and Submit once a song is chosen, the top staying aside", () => {
    expect(layout(true, false, "olivia", true)).toEqual({ showTop: false, showForm: true });
  });

  it("on a phone, brings everything back once the box is empty (spaces count as empty)", () => {
    expect(layout(true, false, "")).toEqual(ALL);
    expect(layout(true, false, "   ")).toEqual(ALL);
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

  it("still pins the prompt above the scrolling part, where swiping down on it closes the pop-out", () => {
    const prompt = markup.match(/<section[^>]*data-part="prompt"[^>]*>/)?.[0];
    expect(prompt, "the prompt card").toBeDefined();
    expect(prompt).toContain("data-drag-handle");
    const promptAt = markup.indexOf('data-part="prompt"');
    const scrollAt = markup.indexOf("data-pull-scroll");
    expect(scrollAt).toBeGreaterThan(-1);
    expect(promptAt).toBeLessThan(scrollAt);
  });

  it("shows who has answered, the search, then the caption and Submit", () => {
    const at = (text: string) => markup.indexOf(text);
    expect(at("Alex has answered.")).toBeGreaterThan(at('data-part="prompt"'));
    expect(at('type="search"')).toBeGreaterThan(at("Alex has answered."));
    expect(at('id="mix-caption"')).toBeGreaterThan(at('type="search"'));
  });
});
