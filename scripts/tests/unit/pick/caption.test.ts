// Caption length, counted the same way by the picker's counter, the server
// and the database (src/features/pick/rules.ts).
import { describe, expect, it } from "vitest";
import { captionLength, cleanCaption } from "@/features/pick/rules";

describe("captions", () => {
  it("are tidied: runs of spaces and line breaks become one space", () => {
    expect(cleanCaption("  so\n\ngood \t now  ")).toBe("so good now");
  });

  it("count an emoji as one character, as the database does", () => {
    expect(captionLength("🎸")).toBe(1);
    expect(captionLength("🎸".repeat(150))).toBe(150);
    expect("🎸".repeat(150).length).toBe(300); // what the counter used to show
  });

  it("are counted as they'll be saved", () => {
    expect(captionLength("  a   b \n")).toBe(3);
    expect(captionLength("   ")).toBe(0);
  });
});
