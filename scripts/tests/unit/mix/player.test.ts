// The player's tapping rules (src/features/mix/player.ts): which half was
// tapped, and where that takes you.
import { describe, expect, it } from "vitest";
import { stepFrom, tapSide } from "@/features/mix/player";

describe("tapSide", () => {
  it("is \"next\" in the right half and \"back\" in the left half of the box", () => {
    // A box from x=100, 200 wide: its middle is x=200.
    expect(tapSide(250, 100, 200)).toBe("next");
    expect(tapSide(150, 100, 200)).toBe("back");
    expect(tapSide(299, 100, 200)).toBe("next");
    expect(tapSide(101, 100, 200)).toBe("back");
  });

  it("counts the middle itself as \"next\", and just before it as \"back\"", () => {
    expect(tapSide(200, 100, 200)).toBe("next");
    expect(tapSide(199.5, 100, 200)).toBe("back");
  });

  it("measures from the box's left edge, not from 0", () => {
    expect(tapSide(60, 0, 100)).toBe("next");
    expect(tapSide(60, 40, 100)).toBe("back");
  });
});

describe("stepFrom", () => {
  it("goes to the next index, or back one", () => {
    expect(stepFrom(1, 5, "next")).toBe(2);
    expect(stepFrom(3, 5, "back")).toBe(2);
    expect(stepFrom(0, 5, "next")).toBe(1);
  });

  it("returns to the rack on \"next\" from the last answer", () => {
    expect(stepFrom(4, 5, "next")).toBe("rack");
  });

  it("stays on the first answer on \"back\"", () => {
    expect(stepFrom(0, 5, "back")).toBe(0);
  });

  it("with one answer: next returns to the rack, back stays", () => {
    expect(stepFrom(0, 1, "next")).toBe("rack");
    expect(stepFrom(0, 1, "back")).toBe(0);
  });
});
