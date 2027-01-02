import "server-only";
import { DbError, type Db } from "@/lib/db";
import type { Database } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Who the figures are for. Pages always load them as the logged-in person, so
// the database checks that they're an admin. `asServer` is only for Radia
// Agents' weekly report, which is written with nobody logged in.
export type LoadAs = { asServer?: boolean };

export const clientFor = async ({ asServer = false }: LoadAs = {}): Promise<Db> => (asServer ? createAdminClient() : createClient());

type Functions = Database["public"]["Functions"];
// The functions that answer with rows.
type RowsFunction = { [N in keyof Functions]: Functions[N]["Returns"] extends unknown[] ? N : never }[keyof Functions];
type RowOf<N extends RowsFunction> = Functions[N]["Returns"] extends (infer Row)[] ? Row : never;

// Runs one of the database's admin_* functions and gives its rows. `what`
// says what's being loaded, for the log. A failure is logged (never with any
// counts or names) and thrown. Get the client from clientFor.
export async function loadRows<N extends RowsFunction>(
  db: Db,
  what: string,
  name: N,
  args: Functions[N]["Args"],
): Promise<RowOf<N>[]> {
  const { data, error } = await db.rpc(name, args);
  if (error) {
    console.error(`Loading ${what} for the admin centre failed:`, error.code, error.message);
    throw new DbError(`Loading ${what}`, error);
  }
  // supabase-js can't work out the rows of a function named by a variable.
  return (data as unknown as RowOf<N>[] | null) ?? [];
}

// The same, for a function that answers with a single row.
export async function loadRow<N extends RowsFunction>(
  db: Db,
  what: string,
  name: N,
  args: Functions[N]["Args"],
): Promise<RowOf<N> | undefined> {
  return (await loadRows(db, what, name, args))[0];
}
