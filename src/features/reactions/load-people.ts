import "server-only";
import { isRelation } from "@/features/people/friend-requests";
import { callRpc, logError, type Db } from "@/lib/db";
import type { Person } from "./types";

// The names, photos and links to you of the people who liked, commented or
// gave a golden record, by their ID. The database keeps the profiles of
// people you aren't connected to private, and gives only this about them
// (people_cards), so it's asked about everyone at once. Anyone it can't name
// is left out, and if it can't be asked at all, so is everyone: the post then
// shows your own people by name, and "Someone" for the rest.
export type People = ReadonlyMap<string, Person>;

// The most the database takes at a time.
const MAX = 200;

export async function loadPeople(db: Db, ids: string[]): Promise<People> {
  const all = [...new Set(ids)];
  const batches = Array.from({ length: Math.ceil(all.length / MAX) }, (_, index) => all.slice(index * MAX, (index + 1) * MAX));
  try {
    const cards = (await Promise.all(batches.map((person_ids) => callRpc(db, "people_cards", { person_ids })))).flatMap((rows) => rows ?? []);
    return new Map(
      cards.map(({ person_id: id, person_name: name, person_photo: photo, relation }) => [
        id,
        { id, name, photo, relation: isRelation(relation) ? relation : undefined },
      ]),
    );
  } catch (error) {
    logError(error, "Loading people's names failed:");
    return new Map();
  }
}
