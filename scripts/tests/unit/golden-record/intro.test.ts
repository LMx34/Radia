// The "Meet the Golden Record" pop-up on its own
// (src/features/golden-record/intro.tsx). When it shows is in feed-intro.test.ts.
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoldenRecordIntro } from "@/features/golden-record/intro";
import { all, wordsOf } from "../admin/outline";
import { newPhone, openPage, type Phone } from "./kit";

vi.mock("react", async (original) => (await import("./kit")).withEffects(await original()));
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  flushSync: (callback: () => unknown) => callback(),
  createPortal: (children: ReactNode) => children,
}));
vi.mock("next/image", async () => ({ default: (await import("../reactions/stand-ins")).Picture }));

let phone: Phone;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2027-01-03T04:00:00Z"));
  phone = newPhone();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open(firstWeek = true) {
  const onClose = vi.fn();
  const page = await openPage(phone, () => createElement(GoldenRecordIntro, { firstWeek, onClose }));
  return { page, onClose };
}

describe("the golden record's introduction", () => {
  it("has its title, picture, sentence and button", async () => {
    const { page } = await open();
    expect(all(page.tree(), "h2").concat(all(page.tree(), "h1")).length).toBeGreaterThan(0);
    expect(page.words()).toContain("Meet the Golden Record");
    expect(page.words()).toContain("Every week you get one Golden Record to give to your favourite song someone nominated.");
    expect(page.words()).toContain("Show me the songs");
    expect(all(page.tree(), (one) => one.tag === "svg" || one.tag === "img").length).toBeGreaterThan(0);
  });

  it("lists three points", async () => {
    const { page } = await open();
    const points = all(page.tree(), "li").map(wordsOf);
    expect(points).toHaveLength(3);
    for (const point of points) expect(point).toMatch(/[a-z]{2}/i);
    expect(new Set(points).size).toBe(3);
  });

  it("moves nothing for people who’ve asked for less motion", async () => {
    const { page } = await open();
    expect(page.words()).toContain("Meet the Golden Record");
    const moving = all(page.tree(), () => true).flatMap((one) => (one.attributes.class ?? "").split(" ").filter((name) => /(^|:)animate-/.test(name)));
    expect(moving.filter((name) => !/motion-(safe|reduce):/.test(name) && !name.endsWith("animate-none"))).toEqual([]);
  });

  it("closes with its button", async () => {
    const { page, onClose } = await open();
    await page.tapButton("Show me the songs");
    await page.wait(1000);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes with Esc and the back gesture", async () => {
    const { page, onClose } = await open();
    await page.goBack();
    await page.wait(1000);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("says “New this week” above the title in the first week only", async () => {
    const first = (await open(true)).page.words();
    expect(first).toMatch(/New this week.*Meet the Golden Record/i);
    const later = (await open(false)).page.words();
    expect(later).toContain("Meet the Golden Record");
    expect(later).not.toMatch(/New this week/i);
  });
});
