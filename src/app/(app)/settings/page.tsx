import { SECONDARY_BUTTON } from "@/components/buttons";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { logOut } from "@/features/auth/actions";
import { BackLink } from "@/features/navigation/back-link";
import { Card } from "@/components/card";
import { FeedbackButton } from "@/features/feedback/button";
import { NameForm } from "@/features/settings/name-form";
import { loadPreferencesIfKnown } from "@/features/first-run/actions";
import { GroupSettings } from "@/features/groups/settings";
import { NotificationSettings } from "@/features/notifications/settings";
import { PhotoForm } from "@/features/settings/photo-form";
import { LAST_CALL_HOURS_BEFORE_REVEAL, REMINDER_HOURS_BEFORE_REVEAL, REVEAL_SCHEDULE } from "@/config";
import { getCurrentUser } from "@/features/auth/current-user";
import { getNotificationKeys } from "@/features/notifications/server";
import { getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";
import { describeWeekdayClock, weeklyTimesAround } from "@/features/reveal/weekly-time";

export const metadata: Metadata = { title: "Settings" };

const HOUR = 60 * 60 * 1000;

// Your settings: your photo, your name, groups, notifications, and logging out.
// "← Back" at the top returns to where you came from (usually your profile).
export default function SettingsPage() {
  return (
    <>
      <BackLink fallback="/" fallbackLabel="Home" />
      <h1 className="mt-2 mb-5 text-2xl font-semibold">Settings</h1>
      <Suspense
        fallback={<div className="h-56 rounded-[18px] bg-surface motion-safe:animate-pulse" />}
      >
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const supabase = await createClient();
  const [keys, { data: settings, error }, { now }, preferences] = await Promise.all([
    getNotificationKeys(),
    supabase
      .from("notification_settings")
      .select("reminder, reveal, friend_request, request_accepted, group_add, comment, golden_record, mix")
      .eq("user_id", user.id)
      .maybeSingle(),
    getRevealTimes(),
    loadPreferencesIfKnown(),
  ]);
  if (error) console.error("Loading notification settings failed:", error.code, error.message);
  // No settings yet means everything is on. The times come from the real
  // schedule (not the dev test mode).
  const { next } = weeklyTimesAround(now, REVEAL_SCHEDULE);
  const zone = REVEAL_SCHEDULE.timeZone;

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <PhotoForm name={user.displayName} photo={user.photo} />
      </Card>
      <Card>
        <NameForm currentName={user.displayName} />
      </Card>
      <Card>
        <GroupSettings friendsCanAdd={preferences && preferences.friendsCanAddToGroups !== false} />
      </Card>
      <Card>
        <NotificationSettings
          publicKey={keys?.publicKey ?? null}
          switches={{
            reminder: settings?.reminder ?? true,
            reveal: settings?.reveal ?? true,
            friend_request: settings?.friend_request ?? true,
            request_accepted: settings?.request_accepted ?? true,
            group_add: settings?.group_add ?? true,
            comment: settings?.comment ?? true,
            golden_record: settings?.golden_record ?? true,
            mix: settings?.mix ?? true,
          }}
          times={{
            lastCall: describeWeekdayClock(next - LAST_CALL_HOURS_BEFORE_REVEAL * HOUR, zone),
            reminder: describeWeekdayClock(next - REMINDER_HOURS_BEFORE_REVEAL * HOUR, zone),
            reveal: describeWeekdayClock(next, zone),
          }}
        />
      </Card>
      <Card>
        <h2 className="text-lg font-semibold">Set up this device</h2>
        <p className="mt-1 text-sm text-balance text-text-muted">
          Adding Radia to your Home Screen and turning on notifications, step by step.
        </p>
        {/* Opens Home with the first-run setup, even on a device that's done it. */}
        <Link
          href="/?setup=1"
          data-show-setup
          className={`mt-4 ${SECONDARY_BUTTON}`}
        >
          Show the setup again
        </Link>
      </Card>
      <Card>
        <h2 className="text-lg font-semibold">How Radia works</h2>
        <p className="mt-1 text-sm text-balance text-text-muted">
          Your song of the week, the Feed and the Midweek Mix, in four quick cards.
        </p>
        {/* Opens Home with the walkthrough's cards. */}
        <Link href="/?walkthrough=1" data-show-walkthrough className={`mt-4 ${SECONDARY_BUTTON}`}>
          Show the walkthrough
        </Link>
      </Card>
      <Card>
        <h2 className="text-lg font-semibold">Feedback</h2>
        <p className="mt-1 mb-4 text-sm text-balance text-text-muted">
          Tell us what you like, what you’d change, or what’s not working.
        </p>
        <FeedbackButton look="settings" />
      </Card>
      <Card>
        <p className="text-sm text-text-muted">Logged in as</p>
        <p className="font-semibold break-all">{user.email}</p>
        <form action={logOut} className="mt-5">
          <button
            type="submit"
            className={`w-full ${SECONDARY_BUTTON}`}
          >
            Log out
          </button>
        </form>
      </Card>
    </div>
  );
}
