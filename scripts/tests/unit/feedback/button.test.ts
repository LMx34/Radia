// The "Leave feedback" button and its sheet (src/features/feedback/button.tsx):
// its two looks, and filling the survey in and sending it. The real action
// runs, against the fake database; the slide-up sheet is a plain stand-in.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SECONDARY_BUTTON } from "@/components/buttons";
import { sendFeedback } from "@/features/feedback/actions";
import { FeedbackButton } from "@/features/feedback/button";
import { forgetUnmounted, resetHooks } from "../posts/hooks-kit";
import { fake } from "../support/fake-supabase";
import { nextState } from "../support/next";
import { EASE, ENJOYMENT, IMPROVEMENT, PROBLEM, QUESTIONS, RECOMMEND } from "./questions";
import { finish, screen } from "./screen";

vi.mock("react", async (original) => (await import("../posts/hooks-kit")).withTestHooks(await original()));
vi.mock("@/components/bottom-sheet", async () => (await import("../reactions/stand-ins")).bottomSheet);
const router = vi.hoisted(() => ({ refreshes: 0 }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push() {}, replace() {}, refresh: () => void (router.refreshes += 1), back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/",
}));
vi.mock("@/features/feedback/actions", async (original) => {
  const real = await original<typeof import("@/features/feedback/actions")>();
  return { sendFeedback: vi.fn(real.sendFeedback) };
});

const OPEN = "Leave feedback";
const SEND = "Send feedback";
const draw = (look: "prompt" | "settings" = "prompt") => screen(createElement(FeedbackButton, { look }));

beforeEach(() => {
  resetHooks();
  forgetUnmounted(); // as React does: what's only in the sheet is lost when it closes
  router.refreshes = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("opening the survey", () => {
  it.each(["prompt", "settings"] as const)("opens a sheet titled Leave feedback, with nothing chosen yet (%s look)", (look) => {
    const view = draw(look);
    expect(view.button(OPEN)).toBeDefined();
    expect(view.sheets()).toEqual([]);
    view.tap(OPEN);
    expect(view.sheets()).toEqual([OPEN]);
    expect(view.questions()).toEqual(QUESTIONS);
    expect([ENJOYMENT, EASE, RECOMMEND].map(view.chosen)).toEqual([[], [], []]);
  });

  it("says the answers go to the people who run Radia, with your name", () => {
    const view = draw();
    view.tap(OPEN);
    expect(view.words()).toMatch(/people who run Radia/i);
    expect(view.words()).toMatch(/\bname\b/i);
  });
});

// Opens the sheet and answers three of the questions.
function filledIn(look?: "prompt" | "settings") {
  const view = draw(look);
  view.tap(OPEN);
  view.choose(ENJOYMENT, 3);
  view.choose(ENJOYMENT, 4);
  view.choose(EASE, 2);
  view.choose(EASE, 2); // changed their mind
  view.choose(RECOMMEND, 0);
  view.type(IMPROVEMENT, "More songs");
  return view;
}
type Screen = ReturnType<typeof draw>;
const answersOn = (view: Screen) => [
  ...[ENJOYMENT, EASE, RECOMMEND].map(view.chosen),
  ...[IMPROVEMENT, PROBLEM].map(view.typed),
];
const ANSWERS = [[4], [], [0], "More songs", ""];

describe("sending the survey", () => {
  it("saves the answers, then thanks them until they close the sheet", async () => {
    const view = filledIn();
    const before = view.words();
    view.tap(SEND);
    await finish();
    expect(fake().argsOf("rpc:send_feedback", "rpc")?.[0]).toMatchObject({ p_enjoyment: 4, p_recommend: 0, p_improvement: "More songs" });
    expect(view.sheets()).toEqual([OPEN]);
    expect(view.words()).not.toBe(before);
    expect(view.words()).toMatch(/thank/i);
    // Fetching the page again now would take the button away, and the open sheet with it.
    expect(router.refreshes + nextState.refreshes).toBe(0);
    view.closeSheet();
    expect(view.sheets()).toEqual([]);
  });

  it("has the Home and Feed buttons gone once it's closed, without a manual refresh", async () => {
    const view = filledIn("prompt");
    view.tap(SEND);
    await finish();
    expect(router.refreshes + nextState.refreshes, "before closing").toBe(0);
    view.closeSheet();
    await finish();
    // Fetched again, rather than only hiding this button: the other page may
    // be kept from before, with its own button still on it.
    expect(router.refreshes + nextState.refreshes, "after closing").toBeGreaterThan(0);
  });

  it("keeps the button in Settings, which opens a fresh, blank survey after sending", async () => {
    const untouched = draw("settings");
    untouched.tap(OPEN);
    const blank = untouched.words();
    resetHooks();
    forgetUnmounted();

    const view = filledIn("settings");
    view.tap(SEND);
    await finish();
    expect(view.words()).toMatch(/thank/i);
    view.closeSheet();
    await finish();
    view.tap(OPEN);
    expect(view.sheets()).toEqual([OPEN]);
    expect(view.questions()).toEqual(QUESTIONS);
    expect(answersOn(view)).toEqual([[], [], [], "", ""]);
    // The same words as the first time: no thank-you left over.
    expect(view.words()).toBe(blank);
  });

  it.each<[string, () => unknown]>([
    ["isn't saved", () => fake().answer("rpc:send_feedback", { error: { code: "XX000", message: "down" } }, { data: null })],
    ["never gets there", () => vi.mocked(sendFeedback).mockRejectedValueOnce(new Error("offline"))],
  ])("shows an error and keeps every answer when it %s, so it can be sent again", async (_how, fail) => {
    fail();
    const view = filledIn();
    const before = view.words();
    view.tap(SEND);
    await finish();
    expect(view.sheets()).toEqual([OPEN]);
    expect(view.words().length).toBeGreaterThan(before.length); // the error
    expect(answersOn(view)).toEqual(ANSWERS);
    view.tap(SEND);
    await finish();
    expect(view.words()).toMatch(/thank/i);
  });

  it("asks someone who has sent 10 in a day to try again tomorrow", async () => {
    fake().answer("rpc:send_feedback", { error: { code: "54000", message: "Too much feedback" } });
    const view = filledIn();
    expect(view.words()).not.toMatch(/tomorrow/i);
    view.tap(SEND);
    await finish();
    expect(view.words()).toMatch(/tomorrow/i);
    expect(answersOn(view)).toEqual(ANSWERS);
  });

  it("keeps the answers when the sheet is closed and opened again before sending", () => {
    const view = filledIn();
    view.closeSheet();
    expect(view.sheets()).toEqual([]);
    view.tap(OPEN);
    expect(answersOn(view)).toEqual(ANSWERS);
  });
});

// --- The looks -----------------------------------------------------------------

const src = fileURLToPath(new URL("../../../../src/", import.meta.url));
const css = readFileSync(join(src, "app/globals.css"), "utf8");
const colour = (token: string) => css.match(new RegExp(`--color-${token}:\\s*(#[0-9a-f]{6})\\b`, "i"))?.[1];
const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(one: string, other: string) {
  const [dark, light] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (light! + 0.05) / (dark! + 0.05);
}
const classesOf = (look: "prompt" | "settings") => String(draw(look).button(OPEN).props.className ?? "").split(/\s+/);
// The colour tokens of a button's plain classes, e.g. border-line-strong.
const tokens = (classes: string[], kind: string) =>
  classes.flatMap((name) => {
    const token = name.match(new RegExp(`^(?:${kind})-([a-z][a-z0-9-]*)$`))?.[1];
    return token && colour(token) ? [token] : [];
  });

describe("the button's look on Home and the Feed", () => {
  it("has a dark red outline with at least 3:1 contrast against the page", () => {
    const outline = tokens(classesOf("prompt"), "border|outline|ring");
    expect(outline).toHaveLength(1);
    const hex = colour(outline[0]!)!;
    const [red, green, blue] = channels(hex);
    expect(red, hex).toBeGreaterThan(1.8 * Math.max(green!, blue!));
    expect(luminance(hex)).toBeLessThan(luminance(colour("rose")!));
    expect(contrast(hex, colour("bg")!)).toBeGreaterThanOrEqual(3);
  });

  it("takes the outline from a colour token nothing else uses", () => {
    const [token] = tokens(classesOf("prompt"), "border|outline|ring");
    expect(token).toBeDefined();
    const users = readdirSync(src, { recursive: true, encoding: "utf8" })
      .map((path) => path.replaceAll("\\", "/"))
      .filter((path) => /\.(tsx?|css)$/.test(path) && path !== "app/globals.css")
      .filter((path) => new RegExp(`-${token}(?![\\w-])`).test(readFileSync(join(src, path), "utf8")));
    expect(users.length).toBeGreaterThan(0);
    expect(users.filter((path) => !path.startsWith("features/feedback/"))).toEqual([]);
  });

  it("has text with at least 4.5:1 contrast, and is at least 44px tall", () => {
    const classes = classesOf("prompt");
    const [text = "text"] = tokens(classes, "text");
    expect(contrast(colour(text)!, colour("bg")!)).toBeGreaterThanOrEqual(4.5);
    const heights = classes.flatMap((name) => {
      const [, steps, px] = name.match(/^(?:min-h|h)-(?:(\d+)|\[(\d+)px\])$/) ?? [];
      return steps ? [Number(steps) * 4] : px ? [Number(px)] : [];
    });
    expect(Math.max(0, ...heights)).toBeGreaterThanOrEqual(44);
  });
});

describe("the button's look in Settings", () => {
  it("is Radia's normal secondary button, without the red outline", () => {
    const classes = classesOf("settings");
    expect(classes).toEqual(expect.arrayContaining(SECONDARY_BUTTON.split(" ")));
    expect(tokens(classes, "border|outline|ring")).toEqual(["line-strong"]);
  });
});
