import { Suspense } from "react";
import { requireAdmin } from "@/features/admin/access";
import { ComingSoon } from "@/features/admin/coming-soon";

// The admin centre's Overview page (admins only, checked here and in the layout).
export default function AdminOverviewPage() {
  return (
    <Suspense fallback={<div className="h-40 rounded-[18px] bg-surface motion-safe:animate-pulse" />}>
      <OverviewContent />
    </Suspense>
  );
}

async function OverviewContent() {
  await requireAdmin();
  return <ComingSoon title="Overview" about="Daily active users, total users, who has picked this week and how fast Radia feels." />;
}
