import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

type Tables = Database["public"]["Tables"];

// The Supabase client every data-layer function is given: the logged-in
// client (createClient), the admin client, or a test fake. The layer never
// makes a client of its own, so queries keep the caller's row-level security.
export type Db = SupabaseClient<Database>;
export type TableName = keyof Tables;
export type Row<T extends TableName> = Tables[T]["Row"];
export type Insert<T extends TableName> = Tables[T]["Insert"];
export type Update<T extends TableName> = Tables[T]["Update"];

// Who made something, as embedded in its row: their name and photo (null if
// the database doesn't let you see them).
export type Author = { display_name: string; avatar_url: string | null } | null;

// A reveal is identified by its timestamp. Accepts a Date or any ISO string
// and gives the form the database compares against. A string that isn't a
// date throws a RangeError before any query is sent.
export function revealKey(revealAt: Date | string): string {
  return new Date(revealAt).toISOString();
}
