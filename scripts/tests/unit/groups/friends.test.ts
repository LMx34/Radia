// The list in "Add friends" (src/features/groups/friends.ts).
import { describe, expect, it } from "vitest";
import { byName, matching, type FriendToAdd } from "@/features/groups/friends";

const friend = (name: string): FriendToAdd => ({ id: name, name, photo: null, canAdd: true });
const names = (friends: FriendToAdd[]) => friends.map(({ name }) => name);

describe("friends to add", () => {
  it("are A to Z, whatever the capitals and accents", () => {
    expect(names(["mia", "Zoë", "Élan", "Ben", "adam"].map(friend).sort(byName))).toEqual(["adam", "Ben", "Élan", "mia", "Zoë"]);
  });

  it("can be searched by any part of the name, ignoring capitals and accents", () => {
    const all = ["Zoë", "Sam Smith", "Mia"].map(friend);
    expect(names(matching(all, "ZOE"))).toEqual(["Zoë"]);
    expect(names(matching(all, " smith "))).toEqual(["Sam Smith"]);
    expect(names(matching(all, "zz"))).toEqual([]);
    expect(names(matching(all, "  "))).toEqual(names(all));
  });
});
