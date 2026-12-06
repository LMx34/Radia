// Checks the album-colour tints (src/features/pick/album-colour.ts) without the
// internet: finding a cover's main colour from its pixels, and turning it
// into a post's tint that always keeps the text easy to read.
//
// Run it with: npm run test:colours

import sharp from "sharp";
import { contrast, fromHex, luminance, mainColour, postTint, toHex, toHsl } from "../../../src/features/pick/album-colour.ts";

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`  ${passed ? "PASS" : "FAIL"}  ${label}${!passed && detail ? ` (${detail})` : ""}`);
}

// A pretend thumbnail: `parts` is a list of [share of the pixels, [r, g, b]].
function pixels(parts, total = 1024) {
  const list = [];
  for (const [share, rgb] of parts) for (let i = 0; i < Math.round(share * total); i += 1) list.push(...rgb);
  return list;
}
const hueOf = (hex) => toHsl(fromHex(hex))[0];
const near = (hue, target, within = 20) => Math.min(Math.abs(hue - target), 360 - Math.abs(hue - target)) <= within;

console.log("Colours as text");
check("#rrggbb round trip", toHex(fromHex("#1a2b3c")) === "#1a2b3c");
check("Anything else isn't a colour", ["#FFF", "red", "#12345g", "", "#1234567"].every((value) => fromHex(value) === null));

console.log("\nA cover's main colour");
check("A plain red cover is red", mainColour(pixels([[1, [210, 30, 40]]])) === "#d21e28");
check(
  "A mostly black cover with a splash of red is red",
  near(hueOf(mainColour(pixels([[0.2, [220, 40, 40]], [0.8, [15, 15, 15]]]))), 0),
);
check(
  "A lively colour beats a bigger dull one",
  near(hueOf(mainColour(pixels([[0.3, [30, 90, 230]], [0.7, [120, 110, 100]]]))), 220, 15),
);
check(
  "The biggest of two lively colours wins",
  near(hueOf(mainColour(pixels([[0.65, [240, 200, 40]], [0.35, [40, 60, 220]]]))), 48, 15),
);
{
  const grey = mainColour(pixels([[0.5, [200, 200, 200]], [0.5, [60, 60, 60]]]));
  check("A black-and-white cover gives grey, which tints nothing", postTint(grey) === null, grey);
}
check("Four bytes a pixel (with see-through) work too", mainColour([210, 30, 40, 255, 210, 30, 40, 255], 4) === "#d21e28");
{
  // A real picture file, read the way the server reads covers.
  const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 30, g: 160, b: 90 } } }).png().toBuffer();
  const { data, info } = await sharp(png).resize(32, 32, { fit: "cover" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  check("A real picture file reads as its colour", mainColour(data, info.channels) === "#1ea05a", mainColour(data, info.channels));
}

console.log("\nThe post's tint");
const TEXT = { text: [0xf5, 0xef, 0xf5], muted: [0xaa, 0x9e, 0xac], lilac: [0xd0, 0xc0, 0xee] };
check("No colour, no tint", postTint(null) === null && postTint(undefined) === null && postTint("") === null);
check("A broken colour, no tint", postTint("not a colour") === null && postTint("#ABCDEF") === null);
check("Grey, black and white covers keep the normal background", ["#808080", "#000000", "#ffffff", "#5a5a5e"].every((c) => postTint(c) === null));
{
  const red = postTint("#d62828");
  const [r, g, b] = fromHex(red ?? "#000000");
  check("A red cover gives a dark red tint", Boolean(red) && r > g && r > b && luminance([r, g, b]) < 0.05, red ?? "none");
}
{
  const blue = postTint("#3a86ff");
  const [r, , b] = fromHex(blue ?? "#000000");
  check("A blue cover gives a dark blue tint", Boolean(blue) && b > r, blue ?? "none");
}
{
  // Every colour there is, more or less: the tint is always dark enough for
  // all of the post's text, or there's no tint.
  let tinted = 0;
  let hardToRead = [];
  for (let red = 0; red < 256; red += 15) {
    for (let green = 0; green < 256; green += 15) {
      for (let blue = 0; blue < 256; blue += 15) {
        const tint = postTint(toHex([red, green, blue]));
        if (!tint) continue;
        tinted += 1;
        const rgb = fromHex(tint);
        const worst = Math.min(...Object.values(TEXT).map((text) => contrast(text, rgb)));
        if (worst < 4.5) hardToRead.push(`${toHex([red, green, blue])} → ${tint} (${worst.toFixed(2)})`);
      }
    }
  }
  check(`Text stays easy to read on every tint (${tinted} colours tried)`, hardToRead.length === 0 && tinted > 3000, hardToRead.slice(0, 3).join(", "));
}

console.log(failures === 0 ? "\nAll album-colour checks passed." : `\n${failures} album-colour check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
