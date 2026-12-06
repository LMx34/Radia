// The stereo on Home: the size of its oval speaker and of everything written
// on it, and their fonts, all in one place. Change a number, save, and Home
// updates. The rest is worked out from these further down, so it follows:
// the tap area, the speaker grille and its shadow, the crescent, the on-air
// light and the sparkles move with the oval; the countdown moves with it and
// stays centred; and the digits keep their shape when they change size.
//
// Units: the drawing's own (docs/design/stereo-option-d.svg). The stereo is
// 640 units wide and shows 320px wide on a phone, so 2 units = 1px. Widths
// and heights here are the whole width and height (the drawing itself gives
// half of them, such as the oval's rx 142 and ry 98).
//
// Positions are on the front panel (600 wide), from its top-left corner: x
// across to the right and y down. The countdown's lines are measured from
// the oval's middle instead (minus means above it), so they move with the
// oval. A text's y is where the bottom of its letters sits.
//
// Fonts: "mono" (Share Tech Mono), "stereo" (Barlow Condensed), "script"
// (Damion) or "sans" (Outfit, the app's everyday font).

export const STEREO: StereoSizes = {
  // The whole stereo: the widest it gets on screen, in px.
  screenWidth: 320,

  // The oval speaker, by its middle. Its rose-gold rim is also the area you
  // tap to pick a song. Whole width and height: 284 across is 142 each side
  // of the middle (the drawing's "142 by 98").
  oval: { x: 252, y: 258, width: 284, height: 196 },

  // The dark glass the countdown sits on, around the oval's middle. Whole
  // width and height too: 236 across is 118 each side (the drawing's
  // "118 by 76").
  glass: { width: 236, height: 152 },

  // The countdown, from top to bottom (each y from the oval's middle).
  // COUNT and DOWN (and "THE PICKS" and "♪ ♫ ♪" at the reveal):
  labels: { size: 9, letterSpacing: 5, countY: -54, downY: 64, font: "stereo" },
  // The days line ("6 DAYS"):
  days: { size: 17, letterSpacing: 2, y: -22, font: "mono" },
  // The big hours:minutes:seconds. `stretch` makes them wider (1.2) or
  // narrower (0.8) than their normal shape. They nearly fill the glass
  // already, so make the glass wider if you make them bigger.
  digits: { size: 58, stretch: 1, y: 34, font: "mono" },
  // "ARE IN!" at the moment of the reveal:
  celebration: { size: 48, y: 29, font: "mono" },

  // "Radia" on the right, by its middle and tilted, and RD-07 under it.
  name: { size: 50, x: 500, y: 284, tilt: -9, font: "script" },
  model: { size: 9, letterSpacing: 3, below: 34, font: "stereo" },

  // The days of the week in the dial window (MON to SUN).
  dial: { size: 11, letterSpacing: 1.5, font: "stereo" },

  // "ON AIR" over the light, once you've picked.
  onAir: { size: 9, letterSpacing: 1.5, font: "stereo" },
};

// ─── Worked out from the numbers above: nothing below needs changing ───────

type Lettering = { size: number; letterSpacing: number; font: Font };
type StereoSizes = {
  screenWidth: number;
  oval: { x: number; y: number; width: number; height: number };
  glass: { width: number; height: number };
  labels: Lettering & { countY: number; downY: number };
  days: Lettering & { y: number };
  digits: { size: number; stretch: number; y: number; font: Font };
  celebration: { size: number; y: number; font: Font };
  name: { size: number; x: number; y: number; tilt: number; font: Font };
  model: Lettering & { below: number };
  dial: Lettering;
  onAir: Lettering;
};

// Each font's class, written out in full so Tailwind finds them.
const FONT_CLASS = {
  mono: "font-mono",
  stereo: "font-stereo",
  script: "font-script",
  sans: "font-sans",
} as const;
type Font = keyof typeof FONT_CLASS;
export const fontClass = (font: Font): string => FONT_CLASS[font];

// The stereo's width on screen, kept in rem as before (320px = 20rem).
export const FRAME_SIZE = { maxWidth: `${STEREO.screenWidth / 16}rem` };

// The whole drawing, and where its front panel (everything below the handle)
// sits in it, so the reference drawing's numbers can be used as they are.
export const VIEW = { width: 640, height: 560 };
export const PANEL = { x: 20, y: 130 };

const round = (value: number) => Math.round(value * 100) / 100;
const { x: cx, y: cy } = STEREO.oval;
const rx = STEREO.oval.width / 2;
const ry = STEREO.oval.height / 2;

// The rim, in the whole drawing's units: the tap area, the countdown's frame,
// the speaker's pulse and where the confetti bursts from at the reveal.
export const OVAL = { cx: PANEL.x + cx, cy: PANEL.y + cy, rx, ry };

// The speaker, in the front panel's units: a soft shadow, the rose-gold rim
// (7 units thick), the grille inside it, and the glass.
export const SPEAKER = {
  centre: { x: cx, y: cy },
  shadow: { cx: cx + 2, cy: cy + 4, rx: rx + 2, ry: ry + 2 },
  rim: { rx, ry },
  grille: { rx: rx - 7, ry: ry - 7 },
  glass: { rx: STEREO.glass.width / 2, ry: STEREO.glass.height / 2 },
};

// The faint shine across the top of the glass, in proportion to it.
const shine = (across: number, up: number) =>
  `${round(cx + across * SPEAKER.glass.rx)} ${round(cy - up * SPEAKER.glass.ry)}`;
export const GLASS_SHINE = `M${shine(-0.82, 0.5)}Q${shine(0, 1.05)} ${shine(0.82, 0.5)}Q${shine(0, 0.78)} ${shine(-0.82, 0.36)}Z`;

// The rose-gold crescent, 12 units left of the oval and level with its middle.
const tip = round(cx - rx - 12);
export const CRESCENT = `M${tip} ${cy - 66}Q${tip - 40} ${cy} ${tip} ${cy + 66}Q${tip - 20} ${cy} ${tip} ${cy - 66}Z`;

// Two four-pointed sparkles: one above the crescent, one off the oval's
// bottom-right.
const sparkle = (x: number, y: number) =>
  [
    [0, -6], [1.2, -1.2], [6, 0], [1.2, 1.2], [0, 6], [-1.2, 1.2], [-6, 0], [-1.2, -1.2],
  ]
    .map(([dx, dy], index) => `${index === 0 ? "M" : "L"}${round(x + dx)} ${round(y + dy)}`)
    .join("") + "Z";
export const SPARKLES = [sparkle(tip - 14, cy - 92), sparkle(round(cx + rx + 16), round(cy + ry - 4))];

// The on-air light, just off the oval's top-left (in the whole drawing's
// units, like the other moving parts).
export const ON_AIR = { cx: round(PANEL.x + cx - rx + 14), cy: round(PANEL.y + cy - ry + 14) };

// The countdown's lines, in the front panel's units.
export const LINES = {
  count: cy + STEREO.labels.countY,
  days: cy + STEREO.days.y,
  digits: cy + STEREO.digits.y,
  celebration: cy + STEREO.celebration.y,
  down: cy + STEREO.labels.downY,
};

// The big digits: the width each of the eight characters ("04:17:52") gets,
// in their normal shape from the reference drawing (25.5 across for a size
// of 58) times `stretch`, and where they start so they're centred on the
// oval.
const cell = round(STEREO.digits.size * (25.5 / 58) * STEREO.digits.stretch);
export const DIGITS = { x: round(cx - 4 * cell), cell };
