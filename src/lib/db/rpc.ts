import type { Database } from "@/lib/database.types";
import { DbError } from "./errors";
import type { Db } from "./types";

type Functions = Database["public"]["Functions"];

// Calls a database function by name, with its arguments and result typed
// from the generated types. Throws a DbError on an error.
export async function callRpc<N extends keyof Functions>(
  db: Db,
  name: N,
  args: Functions[N]["Args"],
): Promise<Functions[N]["Returns"]> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new DbError(`Calling ${name}`, error);
  return data as Functions[N]["Returns"];
}
