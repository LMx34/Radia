// Run 2's stand-in for the Midweek Mix (a /mix page saying "Answering and
// listening are on their way.") is replaced by the pop-out, so that line is
// gone from the app.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SOURCE = fileURLToPath(new URL("../../../../src/", import.meta.url));
const CODE = /\.(ts|tsx|js|jsx|mjs|css|md|json)$/;

// Every file of the app's own code, as paths inside src/.
const sourceFiles = () =>
  readdirSync(SOURCE, { recursive: true, encoding: "utf8" })
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => CODE.test(path));

describe("run 2's placeholder", () => {
  it("is gone from the app: nothing says \"Answering and listening are on their way.\"", () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(50);
    const saying = files.filter((path) => readFileSync(join(SOURCE, path), "utf8").includes("Answering and listening are on their way"));
    expect(saying).toEqual([]);
  });
});
