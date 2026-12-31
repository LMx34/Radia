// The walkthrough's Feed card takes its day and time from REVEAL_SCHEDULE
// (src/config.ts), so here the reveal is on Fridays at 6:30pm instead.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { device } from "./live-kit";
import { account, goToCard, NOW, openWalkthrough, READY } from "./onboarding-kit";

vi.mock("react", async (original) => (await import("./live-kit")).withLiveHooks(await original()));
vi.mock("react/jsx-runtime", async (original) => (await import("./live-kit")).withClassComponents(await original()));
vi.mock("react/jsx-dev-runtime", async (original) => (await import("./live-kit")).withClassComponents(await original()));
// These only work inside Next's own build, or a real page.
vi.mock("next/font/google", () => ({ Bebas_Neue: () => ({ className: "bebas", style: {} }) }));
vi.mock("next/image", async () => {
  const { createElement } = await import("react");
  return { default: ({ src, alt }: { src: string; alt: string }) => createElement("img", { src, alt }) };
});
vi.mock("next/navigation", () => ({
  redirect() {},
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, back() {}, prefetch() {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config")>()),
  REVEAL_SCHEDULE: { day: "Friday", time: "18:30", timeZone: "Australia/Brisbane" },
}));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

it("names the real reveal's day and time on the Feed card", async () => {
  account();
  device(READY);
  const page = await openWalkthrough();
  await goToCard(page, 2);
  expect(page.text()).toContain("Every Friday at 6:30pm, your friends’ songs land in the Feed together.");
});
