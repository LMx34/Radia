// The Midweek Mix CD's sizes (CD in src/features/mix/cd-sizes.ts). They're
// meant to be tuned by hand, like the stereo's, so apart from the disc's own
// size these check how the parts relate, not their exact numbers. All in px,
// measured from the disc's top. The tape is centred across the disc and
// turned by `angle` degrees (negative rises to the right, as CSS rotate()).
import { describe, expect, it } from "vitest";
import { CD } from "@/features/mix/cd-sizes";

const radians = (degrees: number) => (degrees * Math.PI) / 180;

// At the disc's middle, how far the tape's edges are above and below its
// centre line (a turned strip is a little deeper, measured straight down).
const halfDepth = () => CD.tape.height / (2 * Math.cos(radians(CD.tape.angle)));

describe("the disc", () => {
  it("is 80 by 80", () => {
    expect(CD.size).toBe(80);
  });

  it("has the hole inside the see-through ring, inside the silver band, inside the disc", () => {
    expect(CD.hole).toBeGreaterThan(0);
    expect(CD.window).toBeGreaterThan(CD.hole);
    expect(CD.band).toBeGreaterThan(CD.window);
    expect(CD.size).toBeGreaterThan(CD.band);
  });
});

describe("the tape", () => {
  it("is angled about -7 degrees, rising to the right (between -9 and -5)", () => {
    expect(CD.tape.angle).toBeGreaterThanOrEqual(-9);
    expect(CD.tape.angle).toBeLessThanOrEqual(-5);
  });

  it("has its label at about 11px (10 to 12)", () => {
    expect(CD.tape.text).toBeGreaterThanOrEqual(10);
    expect(CD.tape.text).toBeLessThanOrEqual(12);
  });

  it("has its top edge through the middle of the centre hole, and its bottom edge below the hole, so only the top half shows", () => {
    const holeCentre = CD.size / 2;
    const topEdge = CD.tape.y - halfDepth();
    const bottomEdge = CD.tape.y + halfDepth();
    expect(Math.abs(topEdge - holeCentre)).toBeLessThanOrEqual(0.5);
    expect(bottomEdge).toBeGreaterThan(holeCentre + CD.hole / 2);
  });

  it("hangs past the disc's left and right edges, by no more than 8px each side", () => {
    const overhang = (CD.tape.width / 2) * Math.cos(radians(CD.tape.angle)) - CD.size / 2;
    expect(overhang).toBeGreaterThan(0);
    expect(overhang).toBeLessThanOrEqual(8);
  });
});
