// The mutual friend line on a "People you might know" row
// (mutualFriendsLabel in src/features/suggestions/label.ts): "1 mutual
// friend", "N mutual friends", or nothing at all when there are none.
import { describe, expect, it } from "vitest";
import { mutualFriendsLabel } from "@/features/suggestions/label";

describe("the mutual friend line", () => {
  it("says \"1 mutual friend\" for one", () => {
    expect(mutualFriendsLabel(1)).toBe("1 mutual friend");
  });

  it("says \"2 mutual friends\" for two", () => {
    expect(mutualFriendsLabel(2)).toBe("2 mutual friends");
  });

  it("uses the plural with the number for larger counts", () => {
    expect(mutualFriendsLabel(7)).toBe("7 mutual friends");
    expect(mutualFriendsLabel(23)).toBe("23 mutual friends");
  });

  it("shows nothing when there are no mutual friends", () => {
    expect(mutualFriendsLabel(0)).toBeNull();
  });

  it("shows nothing for a count below zero", () => {
    expect(mutualFriendsLabel(-1)).toBeNull();
  });
});
