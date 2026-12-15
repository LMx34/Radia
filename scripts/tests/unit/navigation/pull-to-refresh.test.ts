// Pull to refresh's dial (src/components/pull-to-refresh.tsx) never pushes a
// page down as you arrive on it. Next.js scrolls a page into view when you
// move to it if any of the page's top-level elements starts above the screen,
// and the dial is the first thing on the Feed, People, profiles, group pages
// and Home. Its own box once sat 48px above the screen, so arriving on the
// Feed from Home hid the "Radia" header and the Midweek Mix bar, leaving
// "This week's picks" at the top (Lewis, 15 December 2026).
//
// So the dial's outer box stays put at the top of the screen (or the panel),
// and only the dial inside it moves up out of sight until you pull. How it
// looks while pulling is checked by hand; the arrival is checked in a browser
// by npm run test:feed-position ("S2c").
import { createElement, type ComponentType, type RefObject } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PullToRefresh } from "@/components/pull-to-refresh";

// Its props are optional as a whole (`= {}`), which createElement can't see.
const Dial = PullToRefresh as ComponentType<{ within?: RefObject<HTMLElement | null> }>;

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }) }));

const decode = (text: string) =>
  text.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

// The dial's outer element (data-pull-refresh) and everything inside it.
function dial(markup: string) {
  const start = markup.indexOf("<div");
  const open = markup.slice(start, markup.indexOf(">", start) + 1);
  expect(open).toContain("data-pull-refresh=");
  const style = decode(/ style="([^"]*)"/.exec(open)?.[1] ?? "");
  const className = / class="([^"]*)"/.exec(open)?.[1] ?? "";
  // Up to the status line that follows the dial.
  const inside = decode(markup.slice(start + open.length, markup.indexOf('<p role="status"')));
  return { style, className, inside };
}

describe.each([
  ["on a page", () => renderToStaticMarkup(createElement(Dial))],
  ["in a panel (the Midweek Mix pop-out)", () => renderToStaticMarkup(createElement(Dial, { within: { current: null } }))],
])("pull to refresh's dial, %s, before any pull", (_where, render) => {
  it("comes first, in a box pinned to the top that isn't moved up or out", () => {
    const { style, className } = dial(render());
    expect(className).toMatch(/(^| )top-0( |$)/);
    expect(className).toMatch(/(^| )(fixed|absolute)( |$)/);
    expect(style).not.toMatch(/transform|translate|top:|margin/i);
  });

  it("keeps the dial itself tucked 48px above the top, out of sight, inside that box", () => {
    const { inside } = dial(render());
    expect(inside).toMatch(/transform:translateY\((calc\(env\(safe-area-inset-top\) \+ )?-48px\)?\)/);
    expect(inside).toMatch(/opacity:0/);
  });
});
