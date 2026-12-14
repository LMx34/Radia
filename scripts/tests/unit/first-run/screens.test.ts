// The first-run setup's screens, rendered to markup (src/features/first-run):
// Safari on an iPhone gets the three tap cards (Lewis, 14 December 2026)
// while other browsers keep their steps, and the notifications step's "ask"
// screen has its Bebas Neue headline and the three things notifications bring.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { HomeScreenStep, type HomeScreenStepDetails } from "@/features/first-run/home-screen-step";
import { NotificationsStep, type NotificationsStepDetails } from "@/features/first-run/notifications-step";
import { IOS_BLUE } from "@/features/first-run/art";

// next/font only works inside Next's own build.
vi.mock("next/font/google", () => ({
  Bebas_Neue: () => ({ className: "bebas-neue-test", style: { fontFamily: "Bebas Neue" } }),
}));

const iphone = (iosBrowser: HomeScreenStepDetails["iosBrowser"]): HomeScreenStepDetails => ({
  platform: "iphone",
  inApp: null,
  device: "iPhone",
  iosBrowser,
  androidBrowser: "other",
});

const homeScreen = (details: HomeScreenStepDetails) =>
  renderToStaticMarkup(createElement(HomeScreenStep, { details, onAdded: () => {}, onNotNow: () => {} }));

// The words a person sees, without tags, with spaces tidied.
const words = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .replace(/ ([.,?:])/g, "$1")
    .trim();

describe("step 1 on an iPhone in Safari", () => {
  const markup = homeScreen(iphone("safari"));
  const text = words(markup);

  it("keeps the title, with the new opening line", () => {
    expect(markup).toMatch(/<h2 id="setup-title"[^>]*>Add Radia to your Home Screen<\/h2>/);
    expect(text).toContain("It opens like an app and tells you when the songs drop. Three taps:");
  });

  it("shows three numbered cards in order: ⋯ then Share, Add to Home Screen, then Add", () => {
    const cards = [...markup.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, card]) => words(card));
    expect(cards).toHaveLength(3);
    expect(cards[0]).toBe("Tap ⋯ then Share No ⋯? Tap Share straight away 1");
    expect(cards[1]).toBe("Add to Home Screen Scroll down the list to find it 2");
    expect(cards[2]).toBe("Cancel Add to Home Screen Add Tap Add: The blue button, top right 3");
  });

  it("staggers the cards left, centre and right, each 300px wide", () => {
    const places = [...markup.matchAll(/<li class="([^"]*)"/g)].map(([, classes]) => classes);
    expect(places).toHaveLength(3);
    places.forEach((classes) => expect(classes).toContain("w-[300px]"));
    expect(places.map((classes) => classes.match(/self-(start|center|end)/)?.[1])).toEqual(["start", "center", "end"]);
  });

  it("draws the Add button in iOS blue", () => {
    expect(IOS_BLUE).toBe("#0071e3");
    expect(markup).toContain(`background-color:${IOS_BLUE}`);
  });

  it("ends with the log-in note and the same two buttons", () => {
    expect(text).toContain("Then open Radia from your Home Screen and log in once more.");
    expect(text).toMatch(/I’ve added it Not now$/);
  });

  it("no longer has the picture, the heads-up or the can't-see line", () => {
    expect(text).not.toContain("Heads up");
    expect(text).not.toContain("Can’t see");
    expect(markup).not.toContain("rounded-[2rem]"); // HomeScreenArt's phone
  });
});

describe("step 1 elsewhere stays as it was", () => {
  it.each(["chrome", "firefox", "edge", "other"] as const)("an iPhone in %s keeps the written steps", (browser) => {
    const text = words(homeScreen(iphone(browser)));
    expect(text).toContain("Radia works best from your Home Screen");
    expect(text).toContain("Heads up: you’ll log in once more inside the app, because it doesn’t share this browser’s login.");
    expect(text).toContain("Tap the Share button. It’s in the address bar or the browser’s menu.");
    expect(text).toContain("Keep Open as Web App switched on, then tap Add.");
    expect(text).toContain("Can’t see “Add to Home Screen”?");
    expect(text).not.toContain("Three taps");
  });

  it("Android keeps its steps", () => {
    const text = words(homeScreen({ ...iphone("other"), platform: "android", androidBrowser: "chrome" }));
    expect(text).toContain("Radia works best from your Home Screen");
    expect(text).toContain("Tap Add to Home screen or Install app.");
    expect(text).not.toContain("Three taps");
  });

  it("an app's built-in browser still says to open Radia in Safari", () => {
    const text = words(homeScreen({ ...iphone("other"), inApp: "Instagram" }));
    expect(text).toContain("Open Radia in Safari");
    expect(text).not.toContain("Three taps");
  });
});

describe("step 2, asking for notifications", () => {
  const details = (overrides: Partial<NotificationsStepDetails> = {}): NotificationsStepDetails => ({
    platform: "iphone",
    device: "iPhone",
    publicKey: "test-key",
    blocked: false,
    times: { day: "Sunday", reminder: "10am", reveal: "1pm" },
    ...overrides,
  });
  const render = (overrides?: Partial<NotificationsStepDetails>) =>
    renderToStaticMarkup(createElement(NotificationsStep, { details: details(overrides), onFinish: () => {}, onNotNow: () => {} }));

  it("has the Bebas Neue headline as the focusable title, with ON in lilac after a line break", () => {
    const markup = render();
    const title = markup.match(/<h2 ([^>]*)>([\s\S]*?)<\/h2>/);
    expect(title?.[1]).toContain('id="setup-title"');
    expect(title?.[1]).toContain('tabindex="-1"');
    expect(title?.[1]).toContain("bebas-neue-test");
    for (const look of ["text-[48px]", "leading-[0.95]", "tracking-[0.02em]", "text-center", "uppercase"]) {
      expect(title?.[1]).toContain(look);
    }
    expect(title?.[2]).toBe('Radia works better with notifications<br/><span class="text-lilac">on</span>');
    expect(words(markup)).not.toContain("Turn on notifications We’ll");
  });

  it("lists the three things, with the times from the schedule", () => {
    const rows = [...render({ times: { day: "Saturday", reminder: "9am", reveal: "noon" } }).matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)];
    expect(rows.map(([, row]) => words(row))).toEqual([
      "A nudge at 9am Saturday if you haven’t picked",
      "The moment the songs drop at noon",
      "Friend requests and comments on your song",
    ]);
    expect(rows[0][1]).toContain("text-rose");
    expect(rows[1][1]).toContain("text-lilac");
    expect(rows[2][1]).toContain("text-lilac");
  });

  it("keeps the iPhone note and every button", () => {
    const text = words(render());
    expect(text).toContain("Your iPhone only asks once, so tap Allow when it does.");
    expect(text).toMatch(/Turn on notifications I’ve already done this Maybe later Don’t ask me again$/);
  });

  it("has no iPhone note on a computer", () => {
    expect(words(render({ platform: "desktop" }))).not.toContain("only asks once");
  });

  it("leaves the blocked screen as it was", () => {
    const markup = render({ blocked: true });
    expect(markup).toMatch(/<h2 id="setup-title"[^>]*>Notifications are blocked<\/h2>/);
    expect(markup).not.toContain("bebas-neue-test");
  });
});
