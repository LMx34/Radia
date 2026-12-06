// Helpers for the stereo tests: render Home's stereo to markup in Node, and
// read that markup back as a list of tags.
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// The reveal on Sunday 6 December 2026, 1pm Brisbane, and the one before.
export const REVEAL = Date.parse("2026-12-06T03:00:00Z");
export const PREVIOUS = REVEAL - 7 * 86_400_000;
// "3 DAYS 04:17:52" before the reveal, as in the reference drawing.
export const THREE_DAYS = REVEAL - (3 * 86_400 + 4 * 3600 + 17 * 60 + 52) * 1000;

// The live stereo with its countdown, as Home shows it. Its modules are
// imported each time, so a test can swap in other sizes first.
export async function renderStereo(now: number, onAir = true): Promise<string> {
  const { Stereo } = await import("@/features/stereo/stereo");
  const { Countdown } = await import("@/features/stereo/countdown");
  // The countdown goes in as the stereo's children, given separately.
  const settings = {
    label: "Choose your song",
    live: { next: REVEAL, previous: PREVIOUS, serverNow: now, onAir },
  } as ComponentProps<typeof Stereo>;
  return renderToStaticMarkup(
    createElement(Stereo, settings, createElement(Countdown, { target: REVEAL, previous: PREVIOUS, serverNow: now })),
  );
}

export type Tag = { tag: string; attrs: Record<string, string>; text: string };

// Every opening tag in the markup, with its attributes and (for <text>) its
// words, in order.
export function tags(markup: string): Tag[] {
  const found: Tag[] = [];
  const opening = /<([a-zA-Z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*\/?>/g;
  for (let match = opening.exec(markup); match; match = opening.exec(markup)) {
    const attrs = Object.fromEntries([...match[2].matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value]));
    const text =
      match[1] === "text" ? markup.slice(opening.lastIndex, markup.indexOf("</text>", opening.lastIndex)).replace(/<[^>]+>/g, "") : "";
    found.push({ tag: match[1], attrs, text: decode(text) });
  }
  return found;
}

const decode = (text: string) =>
  text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'");

// The numbers in a path or a list, in order.
export const numbers = (text: string) => (text.match(/-?\d*\.?\d+/g) ?? []).map(Number);

// The text tag with exactly these words.
export function textTag(all: Tag[], words: string): Tag {
  const found = all.find((tag) => tag.tag === "text" && tag.text === words);
  if (!found) throw new Error(`No "${words}" in the stereo`);
  return found;
}

// The countdown's display: the tags inside the link to the song picker.
export function display(markup: string): Tag[] {
  const start = markup.indexOf('<a href="/pick"');
  return tags(markup.slice(start, markup.indexOf("</a>", start)));
}

// The days line and the big digits (in order across), as shown.
export function countdownLines(markup: string, rose: string) {
  const texts = display(markup).filter((tag) => tag.tag === "text");
  const digits = texts
    .filter((tag) => tag.attrs.fill === rose && tag.attrs.textLength && !tag.attrs.opacity)
    .sort((a, b) => Number(a.attrs.x) - Number(b.attrs.x));
  return {
    days: texts.find((tag) => /^(\d+ DAYS?|TODAY|TOMORROW|- DAYS)$/.test(tag.text))?.text,
    digits: digits.map((tag) => tag.text).join(""),
    words: texts.map((tag) => tag.text),
  };
}

// Where the oval's rim, the tap area, the countdown's frame and the speaker's
// pulse are, each as a box in the whole drawing's units (640 by 560).
export function ovalBoxes(markup: string) {
  const all = tags(markup);
  const panel = all.find((tag) => tag.tag === "g" && /^translate\(/.test(tag.attrs.transform ?? ""));
  const [panelX, panelY] = numbers(panel?.attrs.transform ?? "");
  const rim = all.find((tag) => tag.tag === "ellipse" && tag.attrs.fill === "url(#radia-stereo-metal)")!.attrs;
  const fromEllipse = (cx: number, cy: number, rx: number, ry: number) => ({ left: cx - rx, top: cy - ry, width: rx * 2, height: ry * 2 });
  const link = Object.fromEntries(all.find((tag) => tag.tag === "a")!.attrs.style.split(";").map((part) => part.split(":")));
  const percent = (value: string, of: number) => (Number(value.replace("%", "")) / 100) * of;
  const [viewX, viewY, viewWidth, viewHeight] = numbers(display(markup).find((tag) => tag.tag === "svg")!.attrs.viewBox);
  const pulse = all.find((tag) => tag.tag === "ellipse" && tag.attrs.class?.includes("speaker-pulse"))?.attrs;
  return {
    rim: fromEllipse(Number(rim.cx) + panelX, Number(rim.cy) + panelY, Number(rim.rx), Number(rim.ry)),
    tapArea: {
      left: percent(link.left, 640),
      top: percent(link.top, 560),
      width: percent(link.width, 640),
      height: percent(link.height, 560),
    },
    countdownFrame: { left: viewX + panelX, top: viewY + panelY, width: viewWidth, height: viewHeight },
    pulse: pulse && fromEllipse(Number(pulse.cx), Number(pulse.cy), Number(pulse.rx), Number(pulse.ry)),
  };
}
