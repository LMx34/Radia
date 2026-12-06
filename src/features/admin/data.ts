import "server-only";
import type { AdminUserRow } from "./users-table";

// Stub for /feature admin-centre-overview-users: replaced by the implementation.
export async function loadAdminUsers(): Promise<AdminUserRow[]> {
  return [];
}
