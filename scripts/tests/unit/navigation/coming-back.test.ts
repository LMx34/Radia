// Telling Back apart from arriving by a link
// (src/features/navigation/coming-back.ts). The module listens from when it's
// first imported, so each test loads a fresh copy into a pretend browser.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const FEED = "https://radia.test/feed";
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

  it("wears off after a while", async () => {
    const browser = pretendBrowser();
    const comingBack = await load();
    browser.back(FEED);
    browser.wait(11_000);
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
