import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { AdminNav } from "@/features/admin/nav";
import { requireAdmin } from "@/features/admin/access";
import { UsageTracker } from "@/features/analytics/usage-tracker";

// The admin centre's frame, for admin accounts only (see
// src/features/admin/access.ts). Everything, the header included, is drawn
// only once the check has passed, so anyone else sees just "not found".
// Each page checks again, so none can be drawn without it.
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="flex-1" />}>
      <AdminFrame>{children}</AdminFrame>
    </Suspense>
  );
}

async function AdminFrame({ children }: { children: ReactNode }) {
  await requireAdmin();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-10">
      <header className="flex flex-wrap items-center justify-between gap-3 pb-4">
        <div className="flex items-baseline gap-2">
          <span className="font-script text-[34px] leading-normal text-wordmark">Radia</span>
          <span className="text-sm font-semibold tracking-[1px] text-text-muted uppercase">Admin</span>
        </div>
        <Link
          href="/"
          className="flex min-h-11 items-center rounded-full px-3 font-medium text-lilac focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac"
        >
          ← Back to Radia
        </Link>
      </header>
      <AdminNav />
      <main className="mt-6 flex-1">{children}</main>
      <UsageTracker />
    </div>
  );
}
