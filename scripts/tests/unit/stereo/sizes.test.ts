// The stereo's sizes block (STEREO in src/features/stereo/sizes.ts) is meant
// to be changed by hand, so these check it stays useful whatever its numbers
// are: every number and font in it changes the stereo, and the parts worked
// out from it follow (the tap area, the countdown, the crescent and so on).
// Each case renders the real stereo against a copy of sizes.ts whose block
// has been changed, written to a temporary folder.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ReactNode } from "react";
import { afterAll, describe, expect, it, vi } from "vitest";
import { METAL } from "@/features/stereo/parts";
import { STEREO } from "@/features/stereo/sizes";
import { REVEAL, THREE_DAYS, display, numbers, ovalBoxes, renderStereo, tags, textTag, type Tag } from "./render";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));

const project = (path: string) => fileURLToPath(new URL(`../../../../${path}`, import.meta.url));
const SOURCE = readFileSync(project("src/features/stereo/sizes.ts"), "utf8");
const BLOCK = /export const STEREO: StereoSizes = \{[\s\S]*?\r?\n\};/;
const folder = mkdtempSync(join(tmpdir(), "radia-stereo-sizes-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

type Sizes = Record<string, Record<string, unknown> | number>;
type Group<T> = Record<string, T>;
let copies = 0;

// The stereo counting down (3 days, picked) and at the reveal, drawn with the
// sizes block changed by `change`.
async function renderWith(change?: (sizes: Sizes) => void) {
  const sizes = structuredClone(STEREO) as unknown as Sizes;
  change?.(sizes);
  const path = join(folder, `sizes-${(copies += 1)}.ts`);
  writeFileSync(path, SOURCE.replace(BLOCK, `export const STEREO = ${JSON.stringify(sizes)} as unknown as StereoSizes;`));
  vi.resetModules();
  vi.doMock("@/features/stereo/sizes", () => import(/* @vite-ignore */ path));
  try {
    const counting = await renderStereo(THREE_DAYS);
    const zero = await renderStereo(REVEAL);
    return { markup: counting + zero, counting: tags(counting), zero: tags(zero), boxes: ovalBoxes(counting), countdown: display(counting) };
  } finally {
    vi.doUnmock("@/features/stereo/sizes");
  }
}

const x = (all: Tag[], words: string) => Number(textTag(all, words).attrs.x);
const y = (all: Tag[], words: string) => Number(textTag(all, words).attrs.y);

it("the copy of the block is made from the real sizes.ts", () => {
  expect(SOURCE).toMatch(BLOCK);
});

describe("every number and font in the block changes the stereo", async () => {
  const unchanged = (await renderWith()).markup;
  const settings: [string, string][] = Object.entries(STEREO).flatMap(([group, value]) =>
    typeof value === "number" ? [[group, ""] as [string, string]] : Object.keys(value).map((key) => [group, key] as [string, string]),
  );

  it.each(settings)("%s %s", async (group, key) => {
    const changed = await renderWith((sizes) => {
      if (!key) sizes[group] = (sizes[group] as number) + 10;
      else {
        const values = sizes[group] as Group<unknown>;
        values[key] = typeof values[key] === "number" ? (values[key] as number) + 3 : values[key] === "sans" ? "mono" : "sans";
      }
    });
    expect(changed.markup).not.toBe(unchanged);
  });
});

describe("what follows the oval", () => {
  it("resizing and moving it keeps the tap area, the countdown's frame and the pulse on the rim", async () => {
    const { boxes } = await renderWith((sizes) => {
      Object.assign(sizes.oval as Group<number>, { x: STEREO.oval.x + 10, y: STEREO.oval.y + 4, width: STEREO.oval.width + 16, height: STEREO.oval.height - 20 });
    });
    expect(boxes.rim.width).toBe(STEREO.oval.width + 16);
    for (const part of ["tapArea", "countdownFrame", "pulse"] as const) {
      for (const side of ["left", "top", "width", "height"] as const) {
        expect(boxes[part]![side], `${part} ${side}`).toBeCloseTo(boxes.rim[side], 6);
      }
    }
  });

  it("moving it 20 left takes the crescent, sparkles, on-air light and countdown with it, but not the name or the dial", async () => {
    const before = await renderWith();
    const after = await renderWith((sizes) => ((sizes.oval as Group<number>).x -= 20));
    // Every path either stays put (the handle) or moves 20 left (the
    // crescent, the glass's shine and the two sparkles).
    const paths = (all: Tag[]) => all.filter((tag) => tag.tag === "path").map((tag) => numbers(tag.attrs.d));
    const [was, now] = [paths(before.counting), paths(after.counting)];
    const same = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => Math.abs(n - b[i]) < 1e-6);
    let moved = 0;
    was.forEach((points, index) => {
      const shifted = points.map((n, i) => (i % 2 === 0 ? n - 20 : n));
      if (same(now[index], shifted)) moved += 1;
      else expect(now[index], `path ${index}`).toEqual(points);
    });
    expect(moved).toBe(4);
    expect(after.counting.find((tag) => tag.tag === "path" && tag.attrs.fill === METAL)).toBeTruthy();
    const light = (all: Tag[]) => Number(all.find((tag) => tag.tag === "circle" && tag.attrs.r === "3.4")!.attrs.cx);
    expect(light(after.counting)).toBe(light(before.counting) - 20);
    expect(x(after.counting, "ON AIR")).toBe(x(before.counting, "ON AIR") - 20);
    for (const words of ["COUNT", "3 DAYS", "88:88:88", "DOWN"]) expect(x(after.counting, words), words).toBe(x(before.counting, words) - 20);
    for (const words of ["THE PICKS", "ARE IN!", "♪ ♫ ♪"]) expect(x(after.zero, words), words).toBe(x(before.zero, words) - 20);
    expect(x(after.counting, "Radia")).toBe(x(before.counting, "Radia"));
    expect(x(after.counting, "MON")).toBe(x(before.counting, "MON"));
  });

  it("moving it 20 down takes every line of the countdown with it", async () => {
    const before = await renderWith();
    const after = await renderWith((sizes) => ((sizes.oval as Group<number>).y += 20));
    for (const words of ["COUNT", "3 DAYS", "88:88:88", "DOWN"]) expect(y(after.counting, words), words).toBe(y(before.counting, words) + 20);
    expect(y(after.zero, "ARE IN!")).toBe(y(before.zero, "ARE IN!") + 20);
  });
});

describe("the glass and the digits", () => {
  it("a bigger glass grows the glass, and leaves the rim and the tap area alone", async () => {
    const before = await renderWith();
    const after = await renderWith((sizes) => {
      (sizes.glass as Group<number>).width += 20;
      (sizes.glass as Group<number>).height += 10;
    });
    const glass = (all: Tag[]) => all.find((tag) => tag.tag === "ellipse" && tag.attrs.fill === "#0a090c")!.attrs;
    expect([Number(glass(after.counting).rx), Number(glass(after.counting).ry)]).toEqual([
      STEREO.glass.width / 2 + 10,
      STEREO.glass.height / 2 + 5,
    ]);
    expect(after.boxes).toEqual(before.boxes);
  });

  it("bigger digits keep their shape, and stay centred", async () => {
    const cell = (all: Tag[]) => Number(textTag(all, "88:88:88").attrs.textLength) / 8;
    const before = await renderWith();
    const after = await renderWith((sizes) => ((sizes.digits as Group<number>).size += 12));
    const growth = (STEREO.digits.size + 12) / STEREO.digits.size;
    expect(cell(after.countdown)).toBeCloseTo(cell(before.countdown) * growth, 1);
    const ghost = textTag(after.countdown, "88:88:88").attrs;
    expect(Number(ghost.x) + Number(ghost.textLength) / 2).toBeCloseTo(STEREO.oval.x, 6);
  });

  it("stretching the digits makes each one wider, and they stay centred", async () => {
    const cell = (all: Tag[]) => Number(textTag(all, "88:88:88").attrs.textLength) / 8;
    const before = await renderWith();
    const after = await renderWith((sizes) => ((sizes.digits as Group<number>).stretch *= 1.2));
    expect(cell(after.countdown)).toBeCloseTo(cell(before.countdown) * 1.2, 1);
    const ghost = textTag(after.countdown, "88:88:88").attrs;
    expect(Number(ghost.x) + Number(ghost.textLength) / 2).toBeCloseTo(STEREO.oval.x, 6);
  });
});

describe("the rest of the block", () => {
  it("the stereo's width on screen is its widest, in rem as before", async () => {
    const after = await renderWith((sizes) => (sizes.screenWidth = 360));
    expect(after.counting.find((tag) => tag.tag === "div")!.attrs.style).toContain("max-width:22.5rem");
  });

  it("each of the four font names is a font the app loads", async () => {
    const globals = readFileSync(project("src/app/globals.css"), "utf8");
    for (const font of ["mono", "stereo", "script", "sans"]) {
      const after = await renderWith((sizes) => ((sizes.days as Group<string>).font = font));
      expect(textTag(after.countdown, "3 DAYS").attrs.class).toBe(`font-${font}`);
      expect(globals).toMatch(new RegExp(`--font-${font}:`));
    }
  });
});
