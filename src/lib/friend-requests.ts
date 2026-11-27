// Finding people by name and friend requests (Stage 5). Shared by the
// server and the browser.

// How you're linked to someone, as the database reports it:
//   friend    you're friends
//   received  they've asked to be your friend
//   sent      you've asked to be theirs
//   none      none of these (you may still be in a group together)
export const RELATIONS = ["friend", "received", "sent", "none"] as const;
export type Relation = (typeof RELATIONS)[number];

export function isRelation(value: unknown): value is Relation {
  return typeof value === "string" && (RELATIONS as readonly string[]).includes(value);
}

// Searches start once this many letters are typed (the database agrees).
export const MIN_NAME_SEARCH_LENGTH = 2;
export const MAX_NAME_SEARCH_LENGTH = 50;

// What was typed, tidied the way the database tidies it.
export function cleanNameQuery(typed: string): string {
  return typed.replace(/\s+/g, " ").trim().slice(0, MAX_NAME_SEARCH_LENGTH);
}

// Someone found by a search: only their name and photo, and how you're
// linked. `connected`: you already see each other's songs (friends, or in a
// group together), so their profile can be opened.
export type FoundPerson = {
  id: string;
  name: string;
  photo: string | null;
  relation: Relation;
  connected: boolean;
};
