import { done, one } from "./errors";
import type { Db, Row, Update } from "./types";

// Every column others may read. `preferences` is readable only by its owner,
// through my_preferences(), so selecting "*" would be refused.
const PROFILE_COLUMNS = "id, display_name, avatar_url, created_at";

export type Profile = Omit<Row<"profiles">, "preferences">;

export async function getProfile(db: Db, id: string): Promise<Profile | null> {
  return one("Loading a profile", await db.from("profiles").select(PROFILE_COLUMNS).eq("id", id).maybeSingle());
}

// Only the name and photo: preferences change through set_my_preference().
export async function updateProfile(
  db: Db,
  id: string,
  changes: Pick<Update<"profiles">, "display_name" | "avatar_url">,
): Promise<void> {
  done("Updating a profile", await db.from("profiles").update(changes).eq("id", id));
}
