// The rest of Home (src/app/(app)/page.tsx): song of the week stays the main
// thing, so "What’s your song of the week?" stays (with its curly
// apostrophe), and the line "pick a songgg, any songgg" is gone.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const project = (path: string) => fileURLToPath(new URL(`../../../../${path}`, import.meta.url));

describe("Home", () => {
  it("no longer says \"pick a songgg, any songgg\", and still asks \"What’s your song of the week?\"", () => {
    const home = readFileSync(project("src/app/(app)/page.tsx"), "utf8");
    expect(home).toContain("What’s your song of the week?");
    expect(home).not.toContain("pick a songgg");
  });
});
