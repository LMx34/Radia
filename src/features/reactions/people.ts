import type { Comment, Person } from "./types";

// Who's who among the people who liked, commented or gave a golden record.

// Whether someone is marked as not your friend: anyone you aren't friends
// with, group-mates included, but never you, nor someone whose link to you
// couldn't be looked up.
export function isNotFriend(person: Person, youId: string): boolean {
  return person.id !== youId && person.relation !== undefined && person.relation !== "friend";
}

// Who "Liked by …" names: a friend if one liked it, or else anyone but you,
// or else you.
export function firstNamed(likers: Person[], youId: string): Person | null {
  const others = likers.filter((person) => person.id !== youId);
  return others.find((person) => person.relation === "friend") ?? others[0] ?? likers[0] ?? null;
}

export function authorOf({ authorId, name, photo, relation }: Comment): Person {
  return { id: authorId, name, photo, relation };
}
