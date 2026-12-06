import "server-only";
import type { CurrentUser } from "@/features/auth/current-user";

// Stub for /feature admin-centre-collect: replaced by the implementation.
export async function requireAdmin(): Promise<CurrentUser> {
  return undefined as unknown as CurrentUser;
}
