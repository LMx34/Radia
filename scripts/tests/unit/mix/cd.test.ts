// The Midweek Mix CD on Home (MixCd in src/features/mix/cd.tsx), rendered to
// markup in both states. Open: a rainbow shimmer and a glow that pulses
// slowly. Closed (and before the first prompt): plain silver, still. Either
// way it's a link to /mix with the same parts and the "Midweek Mix" tape, and
// its colours are named tokens in globals.css. How it looks and lines up is
// checked by hand in a browser; these check what the markup shows.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MixCd } from "@/features/mix/cd";
import type { MixState } from "@/features/mix/state";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/" }));

const project = (path: string) => fileURLToPath(new URL(`../../../../${path}`, import.meta.url));
const read = (path: string) => readFileSync(project(path), "utf8");

const render = (state: MixState) => renderToStaticMarkup(createElement(MixCd, { state }));

type Tag = { name: string; attrs: Record<string, string>; end: number; selfClosing: boolean };

const decode = (text: string) =>
  text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

// Every opening tag in the markup, with its attributes.
function tagsOf(markup: string): Tag[] {
  const found: Tag[] = [];
  const opening = /<([a-zA-Z][\w-]*)((?:\s+[\w:.-]+(?:="[^"]*")?)*)\s*(\/?)>/g;
  for (let match = opening.exec(markup); match; match = opening.exec(markup)) {
    const attrs = Object.fromEntries([...match[2].matchAll(/([\w:.-]+)="([^"]*)"/g)].map(([, key, value]) => [key, decode(value)]));
    found.push({ name: match[1], attrs, end: opening.lastIndex, selfClosing: match[3] === "/" });
  }
  return found;
}

const classesOf = (tag: Tag) => (tag.attrs.class ?? "").split(/\s+/).filter(Boolean);

// The words inside one element, as read: tags become spaces, spaces collapse.
function textOf(markup: string, tag: Tag): string {
  if (tag.selfClosing) return "";
  const pattern = new RegExp(`<${tag.name}(?=[\\s/>])[^>]*?(/?)>|</${tag.name}>`, "g");
  pattern.lastIndex = tag.end;
  let depth = 1;
  for (let match = pattern.exec(markup); match; match = pattern.exec(markup)) {
    if (match[0].startsWith("</")) {
      depth -= 1;
      if (depth === 0) return words(markup.slice(tag.end, match.index));
    } else if (match[1] !== "/") {
      depth += 1;
    }
  }
  return "";
}

const words = (markup: string) =>
  decode(markup.replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

// The CD's link (the one <a>), if there is one.
const linksOf = (markup: string) => tagsOf(markup).filter((tag) => tag.name === "a");

// Whether the markup uses a colour token by name: as a Tailwind colour class
// (bg-tape, fill-silver-dark/60, from-shimmer-pink, motion-safe:shadow-…),
// or as var(--color-…) (also inside an arbitrary value, or as -(--color-…)).
const COLOUR_UTILITY =
  "(?:bg|fill|stroke|from|via|to|text|border(?:-[xytrbl])?|ring|ring-offset|outline|shadow|inset-shadow|inset-ring|drop-shadow|decoration|accent|caret|divide)";
function usesToken(markup: string, name: string): boolean {
  return new RegExp(`\\(--color-${name}[),]|(?:^|[\\s"':])${COLOUR_UTILITY}-${name}(?![\\w-])`).test(markup);
}

const SHIMMER = ["shimmer-pink", "shimmer-lilac", "shimmer-sky", "shimmer-butter"];
const PARTS = ["rim", "rings", "shine", "band", "window", "hole", "tape"];

// Classes that animate something (Tailwind's animate-none stops animation).
const animationClasses = (markup: string) =>
  tagsOf(markup)
    .flatMap(classesOf)
    .filter((name) => /(^|:)animate-/.test(name) && !/(^|:)animate-none$/.test(name));

// An animation started some other way: SVG's own animation elements, or an
// animation in a style attribute (which motion-safe: can't switch off).
function otherAnimation(markup: string): string[] {
  const svg = markup.match(/<(animate|animateTransform|animateMotion|set)(?=[\s/>])/g) ?? [];
  const styles = tagsOf(markup)
    .map((tag) => tag.attrs.style ?? "")
    .filter((style) => /(^|;)\s*animation(-name)?\s*:/.test(style));
  return [...svg, ...styles];
}

// What an animation class does: from its arbitrary value
// (animate-[name_3s_…]), or its definition in globals.css (--animate-name, or
// an @utility animate-name).
function animationDefinition(className: string, css: string): string | undefined {
  const name = className.replace(/^.*?animate-/, "");
  if (name.startsWith("[")) return name.slice(1, -1).replace(/_/g, " ");
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (
    new RegExp(`--animate-${escaped}\\s*:\\s*([^;]+);`).exec(css)?.[1] ??
    new RegExp(`@utility\\s+animate-${escaped}\\s*\\{[^}]*?animation\\s*:\\s*([^;]+);`).exec(css)?.[1]
  );
}

// The keyframes' name in an animation shorthand, whatever order it's written in.
const NOT_A_NAME = new Set([
  "ease", "ease-in", "ease-out", "ease-in-out", "linear", "step-start", "step-end",
  "infinite", "normal", "reverse", "alternate", "alternate-reverse",
  "none", "forwards", "backwards", "both", "running", "paused",
]);
const keyframesName = (definition: string) =>
  definition
    .replace(/[\w-]+\([^)]*\)/g, " ")
    .split(/[\s,]+/)
    .find((part) => part && !NOT_A_NAME.has(part) && !/^-?\d*\.?\d+(ms|s)?$/.test(part));

// The body of a { … } block that starts at `start` (the index of its "{").
function blockAt(css: string, start: number): string {
  let depth = 0;
  for (let index = start; index < css.length; index += 1) {
    if (css[index] === "{") depth += 1;
    if (css[index] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(start + 1, index);
    }
  }
  return css.slice(start + 1);
}

// A colour written as raw hex (#abc, #aabbcc…), leaving out links to ids in
// the same drawing (url(#…), href="#…").
const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const rawHex = (text: string) => text.replace(/url\(\s*#[^)]*\)/g, "").replace(/href="#[^"]*"/g, "").match(HEX) ?? [];
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe.each([
  ["open", "Midweek Mix, open now"],
  ["closed", "Midweek Mix"],
] as const)("the CD, %s", (state, name) => {
  it(`is one link to /mix, called "${name}" for screen readers, marked with its state`, () => {
    const links = linksOf(render(state));
    expect(links).toHaveLength(1);
    expect(links[0].attrs.href).toBe("/mix");
    expect(links[0].attrs["aria-label"]).toBe(name);
    expect(links[0].attrs["data-state"]).toBe(state);
  });

  it("has every part of a real CD: the rim, rings, shine, silver band, see-through ring, centre hole and tape", () => {
    const parts = new Set(tagsOf(render(state)).map((tag) => tag.attrs["data-part"]));
    for (const part of PARTS) expect(parts.has(part), part).toBe(true);
  });

  it("has \"Midweek Mix\" handwritten on the tape, in the marker font and its dark ink, and nothing else in that font", () => {
    const markup = render(state);
    const marker = tagsOf(markup).filter((tag) => classesOf(tag).includes("font-marker"));
    expect(marker.length).toBeGreaterThan(0);
    for (const tag of marker) expect(textOf(markup, tag)).toBe("Midweek Mix");
    expect(usesToken(markup, "tape"), "tape").toBe(true);
    expect(usesToken(markup, "tape-ink"), "tape-ink").toBe(true);
  });

  it("has no number badges", () => {
    const markup = render(state);
    expect(words(markup)).toContain("Midweek Mix");
    expect(words(markup)).not.toMatch(/\d/);
  });

  it("doesn't paint the centre hole in the page's colour, so the page itself shows through", () => {
    const markup = render(state);
    expect(tagsOf(markup).some((tag) => tag.attrs["data-part"] === "hole")).toBe(true);
    expect(usesToken(markup, "bg")).toBe(false);
  });

  it("never writes a colour as raw hex, in its markup or its code", () => {
    const markup = render(state);
    expect(linksOf(markup)).toHaveLength(1);
    expect(rawHex(markup)).toEqual([]);
    const folder = project("src/features/mix");
    const files = readdirSync(folder).filter((file) => /^cd[\w.-]*\.tsx?$/.test(file));
    expect(files).toContain("cd.tsx");
    for (const file of files) expect(rawHex(withoutComments(read(`src/features/mix/${file}`))), file).toEqual([]);
  });
});

describe("the CD while the mix is open", () => {
  it("shimmers in the rainbow tokens", () => {
    const markup = render("open");
    for (const token of SHIMMER) expect(usesToken(markup, token), token).toBe(true);
  });

  it("has one animation, the pulsing glow, only for people who haven't asked for reduced motion", () => {
    const markup = render("open");
    const animated = animationClasses(markup);
    expect(animated.length).toBeGreaterThan(0);
    for (const name of animated) expect(name).toMatch(/^motion-safe:animate-/);
    expect(new Set(animated).size).toBe(1);
    expect(otherAnimation(markup)).toEqual([]);
  });

  it("pulses about every 3 seconds, for as long as it's open, without moving the CD", () => {
    const css = read("src/app/globals.css");
    const [pulse] = animationClasses(render("open"));
    expect(pulse).toBeDefined();
    const definition = animationDefinition(pulse, css);
    expect(definition, pulse).toBeDefined();
    expect(definition).toMatch(/\binfinite\b/);
    const [, amount, unit] = /(\d*\.?\d+)(ms|s)\b/.exec(definition!) ?? [];
    const seconds = (Number(amount) / (unit === "ms" ? 1000 : 1)) * (/\balternate\b/.test(definition!) ? 2 : 1);
    expect(seconds).toBeGreaterThanOrEqual(2.5);
    expect(seconds).toBeLessThanOrEqual(3.5);
    // Its keyframes (Tailwind's own spin and bounce move things) never turn or shift anything.
    const keyframes = keyframesName(definition!);
    expect(keyframes).toBeDefined();
    expect(["spin", "bounce", "ping"]).not.toContain(keyframes);
    const escaped = keyframes!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const start = css.search(new RegExp(`@keyframes\\s+${escaped}\\s*\\{`));
    if (start >= 0) expect(blockAt(css, css.indexOf("{", start))).not.toMatch(/rotate|translate/);
  });
});

describe("the CD while the mix is closed (or before the first prompt)", () => {
  it("is plain silver, with none of the rainbow", () => {
    const markup = render("closed");
    expect(usesToken(markup, "silver-light"), "silver-light").toBe(true);
    expect(usesToken(markup, "silver-dark"), "silver-dark").toBe(true);
    for (const token of SHIMMER) expect(markup, token).not.toContain(token);
  });

  it("doesn't move or pulse at all", () => {
    const markup = render("closed");
    expect(linksOf(markup)).toHaveLength(1);
    expect(animationClasses(markup)).toEqual([]);
    expect(otherAnimation(markup)).toEqual([]);
  });
});

describe("its colours and font", () => {
  it("has each of the CD's and tape's colours as a named token in globals.css", () => {
    const css = read("src/app/globals.css");
    for (const token of [...SHIMMER, "silver-light", "silver-dark", "tape", "tape-ink"]) {
      expect(css, token).toMatch(new RegExp(`--color-${token}\\s*:`));
    }
  });

  it("loads Permanent Marker like the app's other fonts, as the font-marker font", () => {
    const layout = read("src/app/layout.tsx");
    const css = read("src/app/globals.css");
    expect(layout).toMatch(/import\s*\{[^}]*\bPermanent_Marker\b[^}]*\}\s*from\s*["']next\/font\/google["']/);
    const variable = /--font-marker\s*:\s*var\((--font-[\w-]+)\)/.exec(css)?.[1];
    expect(variable).toBeDefined();
    expect(layout).toContain(`variable: "${variable}"`);
  });
});
