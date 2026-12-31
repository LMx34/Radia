// "Answer to see" is gone from the Midweek Mix: none of its wording is left
// in the app (src/), nor the code that listed who had answered.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as data from "@/lib/db";

const SOURCE = fileURLToPath(new URL("../../../../src/", import.meta.url));

// The app's own code without its comments (which people using Radia never
// see), with line breaks as spaces, so wording split over lines is found.
const codeOf = (path: string) =>
  readFileSync(join(SOURCE, path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|\s)\/\/.*$/gm, " ")
    .replace(/\s+/g, " ");

describe("the wording from before", () => {
  it("is nowhere in the app: no Answer to see their picks, Be the first to answer or have answered", () => {
    const files = readdirSync(SOURCE, { recursive: true, encoding: "utf8" })
      .map((path) => path.replaceAll("\\", "/"))
      .filter((path) => /\.(ts|tsx)$/.test(path));
    expect(files.length).toBeGreaterThan(50);
    const saying = files.filter((path) => /answer to see|be the first to answer|have answered/i.test(codeOf(path)));
    expect(saying).toEqual([]);
  });
});

describe("the code that listed who had answered", () => {
  it("is gone: answerers.ts, and listMixAnswerers from the data layer", () => {
    expect(existsSync(join(SOURCE, "features/mix/answerers.ts"))).toBe(false);
    expect(Object.keys(data)).toContain("listMixAnswers");
    expect(Object.keys(data)).not.toContain("listMixAnswerers");
  });
});
