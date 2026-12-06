// Home's stereo (src/features/stereo/): what it does with the clock, and the
// parts that must always line up. These don't check its exact sizes, which
// are meant to be changed by hand in sizes.ts (see sizes.test.ts for that).
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LILAC, ROSE } from "@/features/stereo/parts";
import { STEREO } from "@/features/stereo/sizes";
import {
  PREVIOUS,
  REVEAL,
  THREE_DAYS,
  countdownLines,
  display,
  numbers,
  ovalBoxes,
  renderStereo,
  tags,
  textTag,
} from "./render";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));

describe("the oval", () => {
  it("the tap area, the countdown's frame and the speaker's pulse are exactly the drawn rim", async () => {
    const boxes = ovalBoxes(await renderStereo(THREE_DAYS));
    for (const part of ["tapArea", "countdownFrame", "pulse"] as const) {
      for (const side of ["left", "top", "width", "height"] as const) {
        expect(boxes[part]![side], `${part} ${side}`).toBeCloseTo(boxes.rim[side], 6);
      }
    }
  });

  it("the tap area is an ellipse, with the label for screen readers", async () => {
    const link = tags(await renderStereo(THREE_DAYS)).find((tag) => tag.tag === "a")!;
    expect(link.attrs.href).toBe("/pick");
    expect(link.attrs.class).toContain("rounded-[50%]");
    expect(link.attrs["aria-label"]).toBe("Choose your song");
  });
});

describe("the countdown's lines", () => {
  it("are all centred on the oval", async () => {
    const shown = display(await renderStereo(THREE_DAYS));
    for (const words of ["COUNT", "3 DAYS", "DOWN"]) expect(Number(textTag(shown, words).attrs.x), words).toBe(STEREO.oval.x);
    const ghost = textTag(shown, "88:88:88").attrs;
    expect(Number(ghost.x) + Number(ghost.textLength) / 2).toBeCloseTo(STEREO.oval.x, 6);
  });

  it("each character of the digits has an equal cell, in order, over the faint 88:88:88", async () => {
    const shown = display(await renderStereo(THREE_DAYS));
    const ghost = textTag(shown, "88:88:88").attrs;
    expect(ghost.fill).toBe(ROSE);
    expect(Number(ghost.opacity)).toBeLessThan(0.2);
    const cell = Number(ghost.textLength) / 8;
    const characters = shown
      .filter((tag) => tag.tag === "text" && tag.attrs.fill === ROSE && tag.attrs.textLength && !tag.attrs.opacity)
      .flatMap((tag) => [...tag.text].map((character, index) => ({ character, x: Number(tag.attrs.x) + index * cell })))
      .sort((a, b) => a.x - b.x);
    expect(characters.map((c) => c.character).join("")).toBe("04:17:52");
    characters.forEach(({ x }, index) => expect(x).toBeCloseTo(Number(ghost.x) + index * cell, 6));
  });
});

describe("the countdown, by Brisbane time", () => {
  const at = async (now: number) => countdownLines(await renderStereo(now), ROSE);

  it.each([
    ["Thursday 9am", "2026-12-02T23:00:00Z", "3 DAYS", "04:00:00"],
    ["Saturday 2pm (under a day, but the reveal is tomorrow)", "2026-12-05T04:00:00Z", "TOMORROW", "23:00:00"],
    ["Sunday 12:59:50pm", "2026-12-06T02:59:50Z", "TODAY", "00:00:10"],
    ["10 seconds after the last reveal (never 7 DAYS)", new Date(PREVIOUS + 10_000).toISOString(), "6 DAYS", "23:59:50"],
  ])("%s: %s… → %s %s", async (_label, now, days, digits) => {
    expect(await at(Date.parse(now))).toMatchObject({ days, digits });
  });

  it("at the reveal: THE PICKS ARE IN!", async () => {
    expect((await at(REVEAL)).words).toEqual(expect.arrayContaining(["THE PICKS", "ARE IN!"]));
    expect((await at(PREVIOUS + 1)).words).toContain("ARE IN!");
  });
});

describe("the display on its own", () => {
  const face = async (secondsLeft?: number, days?: string) => {
    const { CountdownFace } = await import("@/features/stereo/countdown");
    const markup = renderToStaticMarkup(createElement(CountdownFace, { secondsLeft, days }));
    return { ...countdownLines(`<a href="/pick">${markup}</a>`, ROSE), all: tags(markup) };
  };

  it("while the page loads: dashes on both lines", async () => {
    expect(await face()).toMatchObject({ days: "- DAYS", digits: "--:--:--" });
  });

  it("1 DAY, singular", async () => {
    expect(await face(86_405, "1 day")).toMatchObject({ days: "1 DAY", digits: "00:00:05" });
  });

  it("glows in the last minute, with a filter in the same drawing, and not before", async () => {
    const lastMinute = (await face(30, "today")).all;
    const glowing = lastMinute.find((tag) => tag.tag === "g" && tag.attrs.filter);
    const id = glowing?.attrs.filter.match(/^url\(#([\w-]+)\)$/)?.[1];
    expect(id).toBeTruthy();
    expect(lastMinute.some((tag) => tag.tag === "filter" && tag.attrs.id === id)).toBe(true);
    expect((await face(61, "today")).all.some((tag) => tag.tag === "g" && tag.attrs.filter)).toBe(false);
  });

  it("only animates for people who haven't asked for reduced motion", async () => {
    const animated = (await face(30, "today")).all.filter((tag) => /animate-/.test(tag.attrs.class ?? ""));
    expect(animated.length).toBeGreaterThan(0);
    for (const tag of animated) expect(tag.attrs.class).toMatch(/(^|\s)motion-safe:animate-/);
  });
});

describe("the rest of the stereo", () => {
  const frameClass = async (now: number) => tags(await renderStereo(now)).find((tag) => tag.tag === "div")!.attrs.class;

  it("shakes in the last 10 seconds only (and not at zero), unless motion is reduced", async () => {
    expect(await frameClass(REVEAL - 10_000)).toContain("motion-safe:animate-stereo-shake");
    expect(await frameClass(REVEAL - 11_000)).not.toContain("animate-stereo-shake");
    expect(await frameClass(REVEAL)).not.toContain("animate-stereo-shake");
  });

  it("bursts out of the oval at the reveal", async () => {
    expect(await renderStereo(REVEAL)).toContain("motion-safe:animate-burst");
  });

  it("the on-air light is lilac with ON AIR once you've picked, and dark before", async () => {
    const light = async (onAir: boolean) => {
      const all = tags(await renderStereo(THREE_DAYS, onAir));
      return { core: all.find((tag) => tag.tag === "circle" && tag.attrs.r === "3.4")!.attrs.fill, label: all.some((tag) => tag.text === "ON AIR") };
    };
    expect(await light(true)).toEqual({ core: LILAC, label: true });
    expect((await light(false)).label).toBe(false);
    expect((await light(false)).core).not.toBe(LILAC);
  });

  it("the needle moves across the week", async () => {
    const needle = async (now: number) =>
      numbers(tags(await renderStereo(now)).find((tag) => tag.tag === "g" && /translateX/.test(tag.attrs.style ?? ""))!.attrs.style)[0];
    expect(await needle(REVEAL - 60_000)).toBeGreaterThan(await needle(PREVIOUS + 60_000));
  });
});
