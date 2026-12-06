import { Suspense } from "react";
import { requireAdmin } from "@/features/admin/access";
import { ComingSoon } from "@/features/admin/coming-soon";

// The admin centre's Performance page (admins only, checked here and in the layout).
export default function AdminPerformancePage() {
  return (
    <Suspense fallback={<div className="h-40 rounded-[18px] bg-surface motion-safe:animate-pulse" />}>
      <PerformanceContent />
    </Suspense>
  );
}

async function PerformanceContent() {
  await requireAdmin();
  return <ComingSoon title="Performance" about="How long song searches, previews, friend searches and page loads take." />;
}
