// Who counts as "not a friend" in likes, golden records and comments, and who
// "Liked by …" names (src/features/reactions/people.ts).
import { describe, expect, it } from "vitest";
import { firstNamed, isNotFriend } from "@/features/reactions/people";
import type { Person } from "@/features/reactions/types";
import { ALEX, CASEY, RILEY, SAM, YOU } from "./people";

const friend = (person: Person): Person => ({ ...person, relation: "friend" });
const notFriend = (person: Person, relation: Person["relation"] = "none"): Person => ({ ...person, relation });

describe("not a friend", () => {
  it("is anyone you're not friends with, a friend request either way included", () => {
    for (const relation of ["none", "received", "sent"] as const) {
      expect(isNotFriend(notFriend(CASEY, relation), YOU.id), relation).toBe(true);
    }
  });

  it("is never your friend", () => {
    expect([notFriend(SAM), friend(SAM)].map((person) => isNotFriend(person, YOU.id))).toEqual([true, false]);
  });

  it("is never someone whose link to you isn't known", () => {
    expect([notFriend(SAM), SAM].map((person) => isNotFriend(person, YOU.id))).toEqual([true, false]);
  });

  it("is never you, whatever your link to yourself is said to be", () => {
    expect([notFriend(SAM), notFriend(YOU)].map((person) => isNotFriend(person, YOU.id))).toEqual([true, false]);
  });
});

describe("who “Liked by …” names", () => {
  it("is a friend if one liked it, wherever they are in the list", () => {
    expect(firstNamed([YOU, notFriend(CASEY), notFriend(RILEY), friend(SAM)], YOU.id)).toMatchObject({ id: SAM.id });
    expect(firstNamed([friend(SAM), notFriend(CASEY)], YOU.id)).toMatchObject({ id: SAM.id });
  });

  it("is the first friend in the list when there are several", () => {
    expect(firstNamed([notFriend(CASEY), friend(ALEX), friend(SAM)], YOU.id)).toMatchObject({ id: ALEX.id });
  });

  it("is someone else when no friend liked it, before you", () => {
    expect(firstNamed([notFriend(YOU), notFriend(CASEY, "sent"), notFriend(RILEY)], YOU.id)).toMatchObject({ id: CASEY.id });
  });

  it("is you when it's only you, and nobody when nobody liked it", () => {
    expect(firstNamed([YOU], YOU.id)).toMatchObject({ id: YOU.id });
    expect(firstNamed([], YOU.id)).toBeNull();
  });
});
