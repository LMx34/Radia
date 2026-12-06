import { Suspense } from "react";
import { Card } from "@/components/card";
import { requireAdmin } from "@/features/admin/access";
import { loadAdminUsers } from "@/features/admin/data";
import type { AdminUserRow } from "@/features/admin/users-table";
import { UsersView } from "@/features/admin/users-view";

// The admin centre's Users page: every account, sortable and filterable
// (admins only, checked here and in the layout).
export default function AdminUsersPage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">Users</h1>
      <Suspense fallback={<div className="h-96 rounded-[18px] bg-surface motion-safe:animate-pulse" />}>
        <UsersContent />
      </Suspense>
    </>
  );
}

async function UsersContent() {
  await requireAdmin();
  let users: AdminUserRow[];
  try {
    users = await loadAdminUsers();
  } catch {
    return (
      <Card>
        <p className="text-text-muted">Couldn’t load the users. Please try again.</p>
      </Card>
    );
  }
  return <UsersView users={users} />;
}
