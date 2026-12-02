// Stub for /feature db-layer: replaced by the implementation.
/* eslint-disable @typescript-eslint/no-unused-vars */
import type { Database } from "@/lib/database.types";
import type { Db } from "./types";

type Functions = Database["public"]["Functions"];

export async function callRpc<N extends keyof Functions>(
  db: Db,
  name: N,
  args: Functions[N]["Args"],
): Promise<Functions[N]["Returns"]> {
  return undefined as unknown as Functions[N]["Returns"];
}
