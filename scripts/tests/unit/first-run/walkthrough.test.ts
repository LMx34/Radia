// The onboarding walkthrough (FirstRunSetup in src/features/first-run/setup.tsx):
// which accounts see it, when it follows the setup's own steps, moving
// through its four cards, leaving it, and seeing it again from Settings.
// Drawn on a pretend device (./live-kit.ts), with the real server actions
// talking to the fake Supabase.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markHomeScreenAdded } from "@/features/first-run/memory";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";
import { device, IPHONE, saves } from "./live-kit";
import { account, ANDROID, goToCard, keepProgress, NOW, OLD, openHome, openWalkthrough, progressSaved, READY, type Home } from "./onboarding-kit";

vi.mock("react", async (original) => (await import("./live-kit")).withLiveHooks(await original()));
vi.mock("react/jsx-runtime", async (original) => (await import("./live-kit")).withClassComponents(await original()));
vi.mock("react/jsx-dev-runtime", async (original) => (await import("./live-kit")).withClassComponents(await original()));
// These only work inside Next's own build, or a real page.
vi.mock("next/font/google", () => ({ Bebas_Neue: () => ({ className: "bebas", style: {} }) }));
vi.mock("next/image", async () => {
  const { createElement } = await import("react");
  return { default: ({ src, alt }: { src: string; alt: string }) => createElement("img", { src, alt }) };
});
vi.mock("next/navigation", async () => {
  const { Redirect } = await import("../support/next");
  const router = { refresh() {}, push() {}, replace() {}, back() {}, prefetch() {} };
  return {
    redirect: (url: string) => {
      throw new Redirect(url);
    },
    useRouter: () => router,
    usePathname: () => "/",
    useSearchParams: () => new URLSearchParams(),
  };
});

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
// For the tests that open Home many times: room for a slow or busy computer.
const SLOW = 20_000;
const DOWN = { code: "XX000", message: "down" };
const REPLAY = "https://radia.test/?walkthrough=1";
const SETUP_AGAIN = "https://radia.test/?setup=1";

const CARDS = [
  [
    "One song a week",
    "Pick the one song you want your friends to hear. Tap the stereo on Home, search, play a preview, then save. You can change it until the reveal.",
  ],
  [
    "Everyone’s songs, all at once",
    "Every Sunday at 1pm, your friends’ songs land in the Feed together. They stay all week, so play them, like them and talk about them.",
  ],
  [
    "The Midweek Mix",
    "A new prompt every Tuesday, such as “A song for driving home at 2am”. Everyone answers with one song by Friday night.",
  ],
  [
    "How to answer the mix",
    "Tap the CD at the top of Home to hear what your friends chose. When you’re ready, tap “Add yours”, choose a song and submit it. That one’s final.",
  ],
] as const;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("who sees the walkthrough", () => {
  it("shows a new account the walkthrough when the setup has no step for this device", async () => {
    account();
    device(READY);
    expect((await openHome()).step(), "notifications already on").toBe("walkthrough");
    device({ canNotify: false });
    expect((await openHome()).step(), "a browser without notifications").toBe("walkthrough");
    account({ preferences: { notificationsAnswer: "declined" } });
    device();
    expect((await openHome()).step(), "after “Don’t ask me again”").toBe("walkthrough");
  });

  it("never shows an account from before 2027 the walkthrough or the question", async () => {
    device(READY);
    account({ createdAt: "2026-12-31T14:00:00+00:00" });
    expect((await openHome()).step(), "made as 2027 began").toBe("walkthrough");
    account({ createdAt: "2026-12-31T13:59:59+00:00" });
    expect((await openHome()).step(), "made a second earlier").toBeNull();
    account({ createdAt: OLD });
    device();
    const page = await openHome();
    expect(page.step()).toBe("notifications");
    await page.tap("Maybe later");
    expect(page.step()).toBeNull();
  });

  it("keeps progress on the account, so another device doesn't show it again", async () => {
    account();
    device(READY);
    await (await openWalkthrough()).tap("Skip");
    keepProgress();
    device({ ...READY, userAgent: IPHONE, homeScreen: true });
    const phone = await openHome();
    expect(phone.step()).toBe("first-song");
    await phone.tap("Not now");
    keepProgress();
    device(READY);
    expect((await openHome()).step()).toBeNull();
  });

  it("stays away when logged out, or when the account or its preferences can't be loaded", async () => {
    device(READY);
    account();
    expect((await openHome()).step()).toBe("walkthrough");
    fake().answer("table:profiles", { error: DOWN });
    expect((await openHome()).step(), "no account").toBeNull();
    account();
    fake().answer("rpc:my_preferences", { error: DOWN });
    expect((await openHome()).step(), "no preferences").toBeNull();
    account();
    signOut();
    expect((await openHome()).step(), "logged out").toBeNull();
  });
});

describe("after a setup step", () => {
  it.each([
    ["Not now", (page: Home) => page.tap("Not now")],
    ["Esc or the back gesture", (page: Home) => page.cancel()],
  ])("follows the Home Screen step straight away after %s", async (_way, close) => {
    account();
    device({ userAgent: IPHONE });
    const page = await openHome();
    expect(page.step()).toBe("home-screen");
    await close(page);
    expect(page.step()).toBe("walkthrough");
    expect(page.cards()).toEqual(["1"]);
  });

  it.each([
    ["Maybe later", (page: Home) => page.tap("Maybe later")],
    ["Don’t ask me again", (page: Home) => page.tap("Don’t ask me again")],
    ["Esc or the back gesture", (page: Home) => page.cancel()],
    [
      "turning them on",
      async (page: Home) => {
        await page.tap("Turn on notifications");
        expect(page.text()).toContain("You’re all set");
        await page.tap("Start using Radia");
      },
    ],
    [
      "turning them on, then Esc",
      async (page: Home) => {
        await page.tap("Turn on notifications");
        expect(page.text()).toContain("You’re all set");
        await page.cancel();
      },
    ],
  ])("follows the notifications step straight away after %s", async (_way, close) => {
    account();
    device();
    const page = await openHome();
    expect(page.step()).toBe("notifications");
    await close(page);
    expect(page.step()).toBe("walkthrough");
    expect(page.cards()).toEqual(["1"]);
  });

  it("follows the notifications step straight away after I’ve already done this", async () => {
    account();
    const phone = device();
    const page = await openHome();
    expect(page.step()).toBe("notifications");
    phone.permission = "granted"; // turned on in another tab
    phone.subscribed = true;
    await page.tap("I’ve already done this");
    expect(page.step()).toBe("walkthrough");
  });

  it("leads to the first-song question instead, once the walkthrough is over", async () => {
    account({ preferences: { onboarding: "first-song" } });
    for (const [phone, step, button] of [
      [{}, "notifications", "Maybe later"],
      [{ userAgent: IPHONE }, "home-screen", "Not now"],
    ] as const) {
      device(phone);
      const page = await openHome();
      expect(page.step()).toBe(step);
      await page.tap(button);
      expect(page.step()).toBe("first-song");
      expect(page.cards()).toEqual([]);
    }
  });

  it("shows nothing more on that visit after I’ve added it, and carries on another day", async () => {
    account();
    device({ userAgent: IPHONE });
    const page = await openHome();
    expect(page.step()).toBe("home-screen");
    await page.tap("I’ve added it");
    expect(page.step()).toBeNull();
    vi.setSystemTime(NOW + 5 * MINUTE);
    expect((await openHome()).step(), "back on Home, the same visit").toBeNull();
    sessionStorage.clear();
    vi.setSystemTime(NOW + DAY);
    expect((await openHome()).step(), "another visit").toBe("walkthrough");
  });

  it("shows nothing more once Radia has been installed, but follows Not now", async () => {
    account();
    const android = () => {
      device({ userAgent: ANDROID });
      Object.assign(window, { __radiaInstallOffer: { prompt: async () => {}, userChoice: Promise.resolve({ outcome: "accepted" }) } });
    };
    for (const close of [(page: Home) => page.tap("Done"), (page: Home) => page.cancel()]) {
      android();
      const page = await openHome();
      await page.tap("Install Radia");
      expect(page.text()).toContain("Radia is installed");
      markHomeScreenAdded(); // as the root layout's script does once it's installed
      await close(page);
      expect(page.step()).toBeNull();
      expect((await openHome()).step(), "back on Home, the same visit").toBeNull();
    }
    // Installed from the browser's own menu while the step was showing.
    android();
    const installed = await openHome();
    markHomeScreenAdded();
    await installed.tap("Not now");
    expect(installed.step()).toBeNull();
    expect((await openHome()).step(), "back on Home, the same visit").toBeNull();

    android();
    const page = await openHome();
    await page.tap("Not now");
    expect(page.step()).toBe("walkthrough");
  }, SLOW);

  it("never follows the setup opened from Settings, and still waits on Home", async () => {
    for (const [preferences, waiting] of [
      [{}, "walkthrough"],
      [{ onboarding: "first-song" }, "first-song"],
    ] as const) {
      account({ preferences });
      for (const [phone, close] of [
        [{}, (page: Home) => page.tap("Maybe later")],
        [{ userAgent: IPHONE }, (page: Home) => page.tap("Not now")],
        [{ canNotify: false }, null], // no step to show
      ] as const) {
        device({ ...phone, address: SETUP_AGAIN });
        const page = await openHome();
        await close?.(page);
        expect(page.step()).toBeNull();
        // Opening Home as usual afterwards.
        expect((await openHome()).step()).toBe(waiting);
      }
    }
  }, SLOW);

  it("never follows the setup opened from the Feed's notifications pill, and still waits on Home", async () => {
    for (const preferences of [{}, { onboarding: "first-song" }]) {
      account({ preferences });
      device();
      const onClose = vi.fn();
      const page = await openHome({ force: true, onClose });
      expect(page.step()).toBe("notifications");
      await page.tap("Maybe later");
      expect(page.step()).toBeNull();
      expect(onClose).toHaveBeenCalledTimes(1);
    }
    account();
    expect((await openHome()).step()).toBe("walkthrough");
  });
});

describe("the four cards", () => {
  beforeEach(() => {
    account();
    device(READY);
  });

  it("shows them in order, one at a time, with their words and the position", async () => {
    const page = await openWalkthrough();
    for (const [index, [title, text]] of CARDS.entries()) {
      if (index > 0) await page.tap("Next");
      expect(page.cards()).toEqual([String(index + 1)]);
      expect(page.text()).toContain(title);
      expect(page.text()).toContain(text);
      for (const [, other] of CARDS) if (other !== text) expect(page.text()).not.toContain(other);
      expect(page.text()).toContain(`${index + 1} of 4`);
    }
  });

  it("goes back a card with Back, which isn't on the first", async () => {
    const page = await openWalkthrough();
    expect(page.has("Back")).toBe(false);
    await goToCard(page, 4);
    for (const card of ["3", "2", "1"]) {
      expect(page.has("Back")).toBe(true);
      await page.tap("Back");
      expect(page.cards()).toEqual([card]);
    }
    expect(page.has("Back")).toBe(false);
    expect(saves()).toEqual([]);
  });

  it("goes back a card with Esc or the back gesture, and skips from the first", async () => {
    const page = await openWalkthrough();
    await goToCard(page, 3);
    await page.cancel();
    expect(page.cards()).toEqual(["2"]);
    await page.cancel();
    expect(page.cards()).toEqual(["1"]);
    expect(progressSaved()).toEqual([]);
    await page.cancel();
    expect(page.step()).toBe("first-song");
    expect(progressSaved()).toEqual(["first-song"]);
  });

  it.each([1, 2, 3, 4])("goes to the first-song question with Skip on card %i, and never shows by itself again", async (card) => {
    const page = await openWalkthrough();
    await goToCard(page, card);
    await page.tap("Skip");
    expect(page.step()).toBe("first-song");
    expect(page.cards()).toEqual([]);
    expect(progressSaved()).toEqual(["first-song"]);
    keepProgress();
    expect((await openHome()).step()).toBe("first-song");
  });

  it("goes to the first-song question with Next on the last card, and never shows by itself again", async () => {
    const page = await openWalkthrough();
    await goToCard(page, 4);
    await page.tap("Next");
    expect(page.step()).toBe("first-song");
    expect(progressSaved()).toEqual(["first-song"]);
    keepProgress();
    expect((await openHome()).step()).toBe("first-song");
  });

  it("starts again from the first card if Radia was closed partway through", async () => {
    await goToCard(await openWalkthrough(), 3);
    expect(saves()).toEqual([]);
    expect((await openWalkthrough()).cards()).toEqual(["1"]);
  });

  it("carries on when progress can't be saved", async () => {
    fake().answer("rpc:set_my_preference", { error: DOWN });
    const page = await openWalkthrough();
    await page.tap("Skip");
    expect(page.step()).toBe("first-song");
    expect(page.text()).not.toMatch(/couldn’t|didn’t save|try again/i);
  });

  it("shows no pictures from Radia or Spotify, and reads nobody else's data", async () => {
    const page = await openWalkthrough();
    for (let card = 1; card <= 4; card += 1) {
      if (card > 1) await page.tap("Next");
      const pictures = page.all((found) => ["img", "image"].includes(found.type)).map((found) => String(found.props.src ?? found.props.href));
      expect(pictures.filter((address) => /^(https?:)?\/\/|\/api\//.test(address))).toEqual([]);
      expect(page.text()).not.toContain("Test Person");
    }
    const tables = new Set(fake().calls.map((call) => call.key).filter((key) => key.startsWith("table:")));
    expect([...tables].sort()).toEqual(["table:picks", "table:profiles"]);
    // Database functions too: only the account's own preferences, and the notification keys.
    const functions = new Set(fake().calls.map((call) => call.key).filter((key) => key.startsWith("rpc:")));
    expect([...functions].filter((key) => !["rpc:my_preferences", "rpc:notification_keys"].includes(key))).toEqual([]);
  });
});

describe("after the walkthrough, with a pick already", () => {
  it("goes to Home and is done when they have one for the upcoming reveal", async () => {
    account({ pick: true });
    device(READY);
    const page = await openWalkthrough();
    await page.tap("Skip");
    expect(page.step()).toBeNull();
    expect(progressSaved().at(-1)).toBe("done");
  });

  it("goes to Home without being done when that can't be checked", async () => {
    account({ pick: null });
    device(READY);
    const page = await openWalkthrough();
    await page.tap("Skip");
    expect(page.step()).toBeNull();
    expect(progressSaved()).toEqual(["first-song"]);
  });
});

describe("seeing it again from Settings", () => {
  it("shows the first card straight away, before any setup step, for old and new accounts", async () => {
    for (const createdAt of [OLD, undefined]) {
      for (const preferences of [{}, { onboarding: "done" }]) {
        account({ createdAt, preferences });
        device({ userAgent: IPHONE, address: REPLAY });
        await openWalkthrough();
        device({ address: REPLAY });
        await openWalkthrough();
      }
    }
  });

  it("tidies the address, so a refresh doesn't show it again", async () => {
    account({ createdAt: OLD });
    device({ ...READY, address: REPLAY });
    await openWalkthrough();
    expect(window.location.href).toBe("https://radia.test/");
    expect((await openHome()).step()).toBeNull();
  });

  it("has Done instead of Next on the last card, which closes it with no question and saves nothing", async () => {
    for (const createdAt of [OLD, undefined]) {
      account({ createdAt });
      device({ ...READY, address: REPLAY });
      const page = await openWalkthrough();
      expect(page.has("Done")).toBe(false);
      await goToCard(page, 4);
      expect(page.has("Next")).toBe(false);
      await page.tap("Done");
      expect(page.step()).toBeNull();
    }
    expect(saves()).toEqual([]);
  });

  it("closes with Skip on any card, with no question, and saves nothing", async () => {
    account();
    for (const card of [1, 2, 3, 4]) {
      device({ ...READY, address: REPLAY });
      const page = await openWalkthrough();
      await goToCard(page, card);
      await page.tap("Skip");
      expect(page.step()).toBeNull();
    }
    expect(saves()).toEqual([]);
  }, SLOW);

  it("goes back a card with Esc, and closes from the first, saving nothing", async () => {
    account();
    device({ ...READY, address: REPLAY });
    const page = await openWalkthrough();
    await goToCard(page, 2);
    await page.cancel();
    expect(page.cards()).toEqual(["1"]);
    await page.cancel();
    expect(page.step()).toBeNull();
    expect(saves()).toEqual([]);
  });
});
