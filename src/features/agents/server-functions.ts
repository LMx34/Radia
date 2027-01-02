import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

type DatabaseError = { code?: string; message: string };

// Calls one of the database functions that only the app's server may. An error
// is given back, never thrown, and only its code is logged: its words could
// repeat what a chat or a report says.
export async function callAsServer(what: string, name: string, args: Record<string, unknown>): Promise<{ data: unknown; error: DatabaseError | null }> {
  let answered: { data: unknown; error: DatabaseError | null };
  try {
    answered = await createAdminClient().rpc(name as never, args as never);
  } catch {
    answered = { data: null, error: { message: "It couldn't be reached" } };
  }
  if (answered.error && !EXPECTED.has(answered.error.code ?? "")) console.error(`Radia Agents couldn't ${what}:`, answered.error.code ?? "unreachable");
  return answered;
}
// Someone else is asking, the chat has gone, or this answer isn't its own any more.
const EXPECTED = new Set(["55006", "P0002", "55000"]);
