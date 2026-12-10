// The Midweek Mix CD in Home's header: its sizes, all in px, in one place.
// Change a number, save, and Home updates. Tests check how the parts relate
// (scripts/tests/unit/mix/cd-sizes.test.ts), not these exact numbers, apart
// from the disc's 80px.

const SIZES = {
  // The disc's width and height on screen.
  size: 80,

  // From the middle out, each as a whole width (diameter): the centre hole
  // (cut out, so the page shows through), the see-through plastic ring
  // round it, and the silver band round that.
  hole: 10,
  window: 22,
  band: 30,

  // The masking tape: its strip before it's turned, centred across the disc.
  // `angle` is in degrees, and minus rises to the right (as CSS rotate()).
  // `width` is a little wider than the disc, so its ends hang past the edges.
  // `text` is the size of "Midweek Mix" written on it.
  tape: { width: 86, height: 22, angle: -7, text: 11 },
};

// ─── Worked out from the numbers above: nothing below needs changing ───────

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const round = (value: number) => Math.round(value * 100) / 100;

export const CD: {
  size: number;
  hole: number;
  window: number;
  band: number;
  tape: { width: number; height: number; angle: number; y: number; text: number };
} = {
  ...SIZES,
  tape: {
    ...SIZES.tape,
    // Where the tape's centre line crosses the disc's middle, from the disc's
    // top: low enough that its top edge runs through the middle of the hole,
    // so the hole's top half shows and its bottom half is under the tape.
    // (A turned strip is a little deeper, measured straight down.)
    y: round(SIZES.size / 2 + SIZES.tape.height / (2 * Math.cos(radians(SIZES.tape.angle)))),
  },
};
