// Telling Back apart from arriving by a link
// (src/features/navigation/coming-back.ts). The module listens from when it's
// first imported, so each test loads a fresh copy into a pretend browser.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const FEED = "https://radia.test/feed";
const REVEAL_LINK = "https://radia.test/feed?reveal=1";
const HOME = "https://radia.test/";

type Listener = (event: { target?: unknown }) => void;

function pretendBrowser(navigationType: string = "navigate") {
  const windowListeners = new Map<string, Listener>();
  const documentListeners = new Map<string, Listener>();
  let now = 1_000;
  class FakeElement {
    constructor(private readonly inLink: boolean) {}
    closest(selector: string) {
      return selector === "a[href]" && this.inLink ? this : null;
    }
  }
  const location = { href: HOME };
  vi.stubGlobal("Element", FakeElement);
  vi.stubGlobal("window", {
    location,
    addEventListener: (type: string, listener: Listener) => windowListeners.set(type, listener),
  });
  vi.stubGlobal("document", {
    addEventListener: (type: string, listener: Listener) => documentListeners.set(type, listener),
  });
  vi.stubGlobal("performance", {
    now: () => now,
    getEntriesByType: (type: string) => (type === "navigation" ? [{ type: navigationType }] : []),
  });
  return {
    location,
    back(to: string) {
      location.href = to;
      windowListeners.get("popstate")?.({});
    },
    tap(inLink: boolean, to?: string) {
      documentListeners.get("click")?.({ target: new FakeElement(inLink) });
      if (to) location.href = to;
    },
    wait(ms: number) {
      now += ms;
    },
  };
}

async function load() {
  return (await import("@/features/navigation/coming-back")).comingBack;
}

describe("coming back", () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is false when you arrive by a link", async () => {
    const browser = pretendBrowser();
    const comingBack = await load();
    browser.tap(true, FEED);
    expect(comingBack(FEED)).toBe(false);
  });

  it("is true just after Back to that address, and stays true if asked twice", async () => {
    const browser = pretendBrowser();
    const comingBack = await load();
    browser.back(FEED);
    expect(comingBack(FEED)).toBe(true);
    expect(comingBack(FEED)).toBe(true);
    expect(comingBack(HOME)).toBe(false);
  });

  it("wears off after 10 seconds", async () => {
    const browser = pretendBrowser();
    const comingBack = await load();
    browser.back(FEED);
    browser.wait(9_999);
    expect(comingBack(FEED)).toBe(true);
    browser.wait(2);
    expect(comingBack(FEED)).toBe(false);
  });

  it("is cleared by tapping a link, even back to the same address", async () => {
    const browser = pretendBrowser();
    const comingBack = await load();
    browser.back(FEED);
    browser.tap(true, FEED);
    expect(comingBack(FEED)).toBe(false);
  });

  it("isn't cleared by a tap that isn't on a link", async () => {
    const browser = pretendBrowser();
    const comingBack = await load();
    browser.back(FEED);
    browser.tap(false);
    expect(comingBack(FEED)).toBe(true);
  });

  // Radia's own "← Back" (src/features/navigation/back-link.tsx) is a link
  // whose tap goes back: the tap clears the note first, then going back sets
  // it, so it still counts as Back.
  it("counts Radia's own “← Back” link, which is a link that goes back", async () => {
    const browser = pretendBrowser();
    const comingBack = await load();
    browser.tap(true);
    browser.back(REVEAL_LINK);
    expect(comingBack(REVEAL_LINK)).toBe(true);
  });

  it("only counts for the exact address you went back to", async () => {
    const browser = pretendBrowser();
    const comingBack = await load();
    browser.back(FEED);
    expect(comingBack(REVEAL_LINK)).toBe(false);
  });

  it("counts Back that reloaded the whole page", async () => {
    const browser = pretendBrowser("back_forward");
    browser.location.href = FEED;
    const comingBack = await load();
    expect(comingBack(FEED)).toBe(true);
  });

  it("doesn't count an ordinary page load", async () => {
    const browser = pretendBrowser("reload");
    browser.location.href = FEED;
    const comingBack = await load();
    expect(comingBack(FEED)).toBe(false);
  });

  it("is always false on the server", async () => {
    const comingBack = await load();
    expect(comingBack(FEED)).toBe(false);
  });
});
