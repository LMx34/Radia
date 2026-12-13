import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { AdminNav } from "@/features/admin/nav";
import { requireAdmin } from "@/features/admin/access";
import { UsageTracker } from "@/features/analytics/usage-tracker";

// The admin centre's frame, for admin accounts only (see
// src/features/admin/access.ts). Everything, the header included, is drawn
// only once the check has passed, so anyone else sees just "not found".
// Each page checks again, so none can be drawn without it.
//
// It's built for a desktop screen: a slate dashboard in the style of Power BI
// (its own colours, the admin-* tokens in globals.css), using the full width
// of the window up to a very wide screen.
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="flex-1 bg-admin-canvas" />}>
      <AdminFrame>{children}</AdminFrame>
    </Suspense>
  );
}

async function AdminFrame({ children }: { children: ReactNode }) {
  await requireAdmin();
  return (
    <div className="flex flex-1 flex-col bg-admin-canvas font-admin text-admin-text [color-scheme:dark]">
      <header className="sticky top-0 z-30 border-b border-admin-border bg-admin-card/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-[1760px] flex-wrap items-center gap-x-8 gap-y-1 px-6">
          <div className="flex items-baseline gap-2 py-2">
            <span className="font-script text-[26px] leading-normal text-wordmark">Radia</span>
            <span className="text-xs font-semibold tracking-[1.5px] text-admin-text-2 uppercase">Admin centre</span>
          </div>
          <AdminNav />
          <Link
            href="/"
            className="ml-auto flex min-h-11 items-center rounded px-2 text-sm font-medium text-admin-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-admin-accent"
          >
            ← Back to Radia
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1760px] flex-1 px-6 pt-6 pb-12">{children}</main>
      {/* Page-load timings only: time in the admin centre isn't a visit. */}
      <UsageTracker countsAsVisit={false} />
    </div>
  );
}
