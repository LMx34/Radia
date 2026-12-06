// Album-colour tints for Feed posts, like Spotify's. Each pick stores its
// album cover's main colour, worked out once when it's saved (`mainColour`),
// and each post is tinted with a dark, gentle version of it that keeps the
// text easy to read (`postTint`). No imports, so the server, the scripts and
// the tests can all use it.

export type Rgb = [number, number, number];

const HEX = /^#[0-9a-f]{6}$/;

export function isColour(value: unknown): value is string {
  return typeof value === "string" && HEX.test(value);
}

export function toHex(rgb: Rgb): string {
  return `#${rgb.map((part) => Math.round(Math.min(255, Math.max(0, part))).toString(16).padStart(2, "0")).join("")}`;
}

export function fromHex(hex: string): Rgb | null {
  if (!isColour(hex)) return null;
  return [0, 2, 4].map((at) => parseInt(hex.slice(1 + at, 3 + at), 16)) as Rgb;
}

// Hue 0–360, saturation and lightness 0–1.
export function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [red, green, blue] = [r / 255, g / 255, b / 255];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  if (max === min) return [0, 0, lightness];
  const range = max - min;
  const saturation = lightness > 0.5 ? range / (2 - max - min) : range / (max + min);
  let hue;
  if (max === red) hue = (green - blue) / range + (green < blue ? 6 : 0);
  else if (max === green) hue = (blue - red) / range + 2;
  else hue = (red - green) / range + 4;
  return [hue * 60, saturation, lightness];
}

export function fromHsl(hue: number, saturation: number, lightness: number): Rgb {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const part = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const base = lightness - chroma / 2;
  const [r, g, b] =
    hue < 60 ? [chroma, part, 0]
    : hue < 120 ? [part, chroma, 0]
    : hue < 180 ? [0, chroma, part]
    : hue < 240 ? [0, part, chroma]
    : hue < 300 ? [part, 0, chroma]
    : [chroma, 0, part];
  return [(r + base) * 255, (g + base) * 255, (b + base) * 255];
}

// How bright a colour looks (WCAG's relative luminance), 0–1.
export function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((part) => {
    const value = part / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// WCAG's contrast ratio between two colours, 1–21. Body text needs 4.5.
export function contrast(one: Rgb, other: Rgb): number {
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

function mix(one: Rgb, other: Rgb, otherShare: number): Rgb {
  return one.map((part, index) => part * (1 - otherShare) + other[index] * otherShare) as Rgb;
}

// The cover's main colour, from a small thumbnail's pixels (`channels` bytes
// each, red, green and blue first): its most common lively hue, averaged.
// Near-black, near-white and grey pixels don't count. A cover with hardly
// any colour gives its plain average instead (which then tints nothing,
// because `postTint` leaves greys alone).
const HUE_BUCKETS = 18; // 20° each
export function mainColour(pixels: ArrayLike<number>, channels = 3): string {
  const buckets = Array.from({ length: HUE_BUCKETS }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  const all = { count: 0, r: 0, g: 0, b: 0 };
  for (let at = 0; at + 2 < pixels.length; at += channels) {
    const rgb: Rgb = [pixels[at], pixels[at + 1], pixels[at + 2]];
    all.count += 1;
    all.r += rgb[0];
    all.g += rgb[1];
    all.b += rgb[2];
    const [hue, saturation, lightness] = toHsl(rgb);
    if (saturation < 0.2 || lightness < 0.1 || lightness > 0.92) continue;
    // Livelier pixels count for more, so a splash of colour beats a dull wash.
    const weight = saturation * (1 - Math.abs(lightness - 0.5));
    const bucket = buckets[Math.floor(hue / (360 / HUE_BUCKETS)) % HUE_BUCKETS];
    bucket.weight += weight;
    bucket.r += rgb[0] * weight;
    bucket.g += rgb[1] * weight;
    bucket.b += rgb[2] * weight;
  }
  if (all.count === 0) return "#000000";
  const best = buckets.reduce((top, bucket) => (bucket.weight > top.weight ? bucket : top));
  // At least a sixteenth of the cover's worth of lively colour.
  if (best.weight < all.count / 16) return toHex([all.r / all.count, all.g / all.count, all.b / all.count]);
  return toHex([best.r / best.weight, best.g / best.weight, best.b / best.weight]);
}

// The colours drawn on a post: the main text, the muted text and the lilac
// names (Mauve dusk's text, text-muted and lilac).
const TEXT_COLOURS: Rgb[] = [
  [0xf5, 0xef, 0xf5],
  [0xaa, 0x9e, 0xac],
  [0xd0, 0xc0, 0xee],
];
const PLUM: Rgb = [0x1c, 0x17, 0x1e]; // Radia's surface colour (near-black plum)
const PLUM_SHARE = 0.3; // how much plum goes into every tint
const MAX_LUMINANCE = 0.04; // dark enough for all the text above
const MIN_CONTRAST = 4.5;

// The tint for a post whose cover has this main colour: the same hue,
// darkened and softened, and blended with Radia's near-black plum so it
// stays in the Mauve dusk style. Null (the normal background) for no colour, a grey one, or
// one the text wouldn't be easy to read on.
export function postTint(colour: string | null | undefined): string | null {
  const rgb = colour ? fromHex(colour) : null;
  if (!rgb) return null;
  const [hue, saturation] = toHsl(rgb);
  if (saturation < 0.15) return null;
  const softened = Math.min(saturation, 0.75) * 0.8;
  let tint: Rgb = PLUM;
  for (let lightness = 0.26; lightness >= 0.08; lightness -= 0.01) {
    tint = mix(fromHsl(hue, softened, lightness), PLUM, PLUM_SHARE);
    if (luminance(tint) <= MAX_LUMINANCE) break;
  }
  const rounded = fromHex(toHex(tint)) as Rgb;
  if (TEXT_COLOURS.some((text) => contrast(text, rounded) < MIN_CONTRAST)) return null;
  return toHex(rounded);
}
