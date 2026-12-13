// The "who has answered" line in the Midweek Mix (answerersLine in
// src/features/mix/answerers.ts): the names of your people who have answered,
// earliest answer first, as written in Radia. It never names their songs.
import { describe, expect, it } from "vitest";
import { answerersLine } from "@/features/mix/answerers";

describe("answerersLine", () => {
  it("asks you to be the first when nobody has answered", () => {
    expect(answerersLine([])).toBe("Be the first to answer.");
  });

  it("names one person, with \"their pick\"", () => {
    expect(answerersLine(["Alex"])).toBe("Alex has answered. Answer to see their pick.");
  });

  it("names two people with \"and\"", () => {
    expect(answerersLine(["Alex", "Sam"])).toBe("Alex and Sam have answered. Answer to see their picks.");
  });

  it("names all three of three people", () => {
    expect(answerersLine(["Alex", "Sam", "Riley"])).toBe("Alex, Sam and Riley have answered. Answer to see their picks.");
  });

  it("names the first two of four, then how many more", () => {
    expect(answerersLine(["Alex", "Sam", "Riley", "Jordan"])).toBe(
      "Alex, Sam and 2 others have answered. Answer to see their picks.",
    );
  });

  it("names the first two of six, then how many more", () => {
    expect(answerersLine(["Alex", "Sam", "Riley", "Jordan", "Casey", "Morgan"])).toBe(
      "Alex, Sam and 4 others have answered. Answer to see their picks.",
    );
  });

  it("keeps the order it's given (earliest answer first)", () => {
    expect(answerersLine(["Sam", "Alex"])).toBe("Sam and Alex have answered. Answer to see their picks.");
    expect(answerersLine(["Riley", "Alex", "Sam", "Jordan"])).toBe(
      "Riley, Alex and 2 others have answered. Answer to see their picks.",
    );
  });

  it("uses names exactly as they're written in Radia", () => {
    expect(answerersLine(["Sam (demo)", "jordan", "Zoë 🎧"])).toBe(
      "Sam (demo), jordan and Zoë 🎧 have answered. Answer to see their picks.",
    );
    const long = "Alexandra Catherine Montgomery-Smythe of the Northern Rivers";
    expect(answerersLine([long])).toBe(`${long} has answered. Answer to see their pick.`);
  });
});
