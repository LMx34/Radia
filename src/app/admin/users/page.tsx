import { Suspense } from "react";
import { requireAdmin } from "@/features/admin/access";
import { ComingSoon } from "@/features/admin/coming-soon";

// The admin centre's Users page (admins only, checked here and in the layout).
export default function AdminUsersPage() {
  return (
    <Suspense fallback={<div className="h-40 rounded-[18px] bg-surface motion-safe:animate-pulse" />}>
      <UsersContent />
    </Suspense>
  );
}

async function UsersContent() {
  await requireAdmin();
  return <ComingSoon title="Users" about="Everyone with an account: when they joined, when they were last seen, and how much they use Radia." />;
}
