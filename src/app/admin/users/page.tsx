import { Suspense } from "react";
import { requireAdmin } from "@/features/admin/access";
import { loadAdminUsers } from "@/features/admin/data";
import { loadOrNull } from "@/features/admin/load-or-null";
import { LoadFailed, LoadingBlock, PageHeader } from "@/features/admin/ui";
import { UsersView } from "@/features/admin/users-view";

// The admin centre's Users page: every account, sortable and filterable
// (admins only, checked here and in the layout).
export default function AdminUsersPage() {
  return (
    <>
      <PageHeader title="Users" subtitle="Every account. Click a column’s heading to sort by it, and again to reverse it. Times are Brisbane time." />
      <Suspense fallback={<LoadingBlock />}>
        <UsersContent />
      </Suspense>
    </>
  );
}

async function UsersContent() {
  await requireAdmin();
  const users = await loadOrNull(loadAdminUsers);
  return users ? <UsersView users={users} /> : <LoadFailed what="the users" />;
}
