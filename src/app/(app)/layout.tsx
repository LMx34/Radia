import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { TrackNavigation } from "@/features/navigation/back-link";
import { HeaderAvatar } from "@/features/navigation/header-avatar";
import { BottomNav, BottomNavPlaceholder } from "@/features/navigation/bottom-nav";
import { NotificationsSync } from "@/features/notifications/sync";
import { ResumeTracker } from "@/features/navigation/resume-tracker";
import { UsageTracker } from "@/features/analytics/usage-tracker";
import { NamesLookSwitch } from "@/features/reactions/names-look";
import { getCurrentUser } from "@/features/auth/current-user";
import { createClient } from "@/lib/supabase/server";

// The frame around every logged-in page: the name at the top, your avatar in
// the top-right corner, and the bar along the bottom (with a dot on the
// planet when a friend request is waiting). Home has its own header, with the
// Midweek Mix CD (HomeHeader), so this one steps aside there
// (HideSiteHeader hides [data-site-header]).
//
// `modal` is the pop-out slot (src/app/(app)/@modal): the Midweek Mix opens
// there, over whichever page it was opened from.
export default function AppLayout({ children, modal }: { children: ReactNode; modal: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
      <header data-site-header className="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-1">
        <Link href="/" className="font-script text-[34px] leading-normal text-wordmark">
          Radia
        </Link>
        <Suspense fallback={<span className="size-9 rounded-full bg-avatar" />}>
          <HeaderAvatar />
        </Suspense>
      </header>
      {/* Clear of the bottom bar (53px plus the home bar's space) and 12px more. */}
      <main className="flex-1 px-4 pt-2 pb-[calc(max(env(safe-area-inset-bottom),0.75rem)+4.0625rem)]">{children}</main>
      {modal}
      {/* Previews only, while the look of people who aren't your friends is chosen. */}
      {process.env.VERCEL_ENV !== "production" && <NamesLookSwitch />}
      <Suspense fallback={<BottomNavPlaceholder />}>
        <BottomNavWithRequests />
        <TrackNavigation />
        <ResumeTracker />
        <UsageTracker />
        <DeviceSync />
      </Suspense>
    </div>
  );
}

// The bottom bar, told how many friend requests are waiting for you. (It's
// worked out when a page loads, and again whenever you answer a request.)
async function BottomNavWithRequests() {
  const user = await getCurrentUser();
  if (!user) return <BottomNav />;
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("friend_requests")
    .select("*", { count: "exact", head: true })
    .eq("to_id", user.id);
  if (error) console.error("Counting friend requests failed:", error.code, error.message);
  return <BottomNav friendRequests={count ?? 0} />;
}

// Keeps this device's notifications going to whoever is logged in.
async function DeviceSync() {
  const user = await getCurrentUser();
  return user ? <NotificationsSync userId={user.id} /> : null;
}

