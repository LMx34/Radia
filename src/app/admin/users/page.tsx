import { Suspense } from "react";
import { requireAdmin } from "@/features/admin/access";
import { loadAdminUsers } from "@/features/admin/data";
import { EmptyPanel, LoadingBlock, PageHeader } from "@/features/admin/ui";
import type { AdminUserRow } from "@/features/admin/users-table";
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
  let users: AdminUserRow[];
  try {
    users = await loadAdminUsers();
  } catch {
    return <EmptyPanel>Couldn’t load the users. Please try again.</EmptyPanel>;
  }
  return <UsersView users={users} />;
}
