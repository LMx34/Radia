// The line about mutual friends on the profile of someone you're not
// connected to (src/features/people/mutual-friends.ts).
import { expect, it } from "vitest";
import { mutualFriendsLine } from "@/features/people/mutual-friends";

it("names one or two mutual friends", () => {
  expect(mutualFriendsLine(["Sam"])).toBe("Friends with Sam");
  expect(mutualFriendsLine(["Sam", "Theo"])).toBe("Friends with Sam and Theo");
});

it("names the first two and counts the rest when there are more", () => {
  expect(mutualFriendsLine(["Sam", "Theo", "Mia", "Alex"])).toBe("Friends with Sam, Theo and 2 others");
  expect(mutualFriendsLine(["Sam", "Theo", "Mia", "Alex", "Riley", "Casey"])).toBe("Friends with Sam, Theo and 4 others");
});

it("says “1 other” for a third", () => {
  expect(mutualFriendsLine(["Sam", "Theo", "Mia"])).toBe("Friends with Sam, Theo and 1 other");
});

it("says nothing with none", () => {
  expect([mutualFriendsLine(["Sam"]), mutualFriendsLine([])]).toEqual(["Friends with Sam", null]);
});
