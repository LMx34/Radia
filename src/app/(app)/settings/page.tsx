import { SECONDARY_BUTTON } from "@/components/buttons";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { logOut } from "@/features/auth/actions";
import { BackLink } from "@/features/navigation/back-link";
import { Card } from "@/components/card";
import { NameForm } from "@/features/settings/name-form";
import { NotificationSettings } from "@/features/notifications/settings";
import { PhotoForm } from "@/features/settings/photo-form";
import { REMINDER_HOURS_BEFORE_REVEAL, REVEAL_SCHEDULE } from "@/config";
import { getCurrentUser } from "@/features/auth/current-user";
import { getNotificationKeys } from "@/features/notifications/server";
import { getMySpotifyStatus } from "@/features/spotify/actions";
import { SpotifyOutcome } from "@/features/spotify/outcome";
import { SpotifyPicture, SpotifyPicturePlaceholder } from "@/features/spotify/picture";
import { SpotifySettings } from "@/features/spotify/settings";
import { getRevealTimes } from "@/features/reveal/times";
import { createClient } from "@/lib/supabase/server";
import { describeWeekdayClock, weeklyTimesAround } from "@/features/reveal/weekly-time";

export const metadata: Metadata = { title: "Settings" };

const HOUR = 60 * 60 * 1000;

// Your settings: your photo, your name, notifications, Spotify (while that
// feature is switched on), and logging out.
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
  const [keys, { data: settings, error }, { now }, spotify] = await Promise.all([
    getNotificationKeys(),
    supabase
      .from("notification_settings")
      .select("reminder, reveal, friend_request, request_accepted, comment")
      .eq("user_id", user.id)
      .maybeSingle(),
    getRevealTimes(),
    getMySpotifyStatus(),
  ]);
  if (error) console.error("Loading notification settings failed:", error.code, error.message);
  // No settings yet means everything is on. The times come from the real
  // schedule (not the dev test mode).
  const { next } = weeklyTimesAround(now, REVEAL_SCHEDULE);
  const zone = REVEAL_SCHEDULE.timeZone;

  return (
    <div className="flex flex-col gap-5">
      <SpotifyOutcome />
      <Card>
        <PhotoForm name={user.displayName} photo={user.photo} />
      </Card>
      <Card>
        <NameForm currentName={user.displayName} />
      </Card>
      <Card>
        <NotificationSettings
          publicKey={keys?.publicKey ?? null}
          switches={{
            reminder: settings?.reminder ?? true,
            reveal: settings?.reveal ?? true,
            friend_request: settings?.friend_request ?? true,
            request_accepted: settings?.request_accepted ?? true,
            comment: settings?.comment ?? true,
          }}
          times={{
            reminder: describeWeekdayClock(next - REMINDER_HOURS_BEFORE_REVEAL * HOUR, zone),
            reveal: describeWeekdayClock(next, zone),
          }}
        />
      </Card>
      {spotify.enabled && (
        <Card>
          <SpotifySettings
            connected={spotify.connected}
            spotifyName={spotify.spotifyName}
            picture={
              spotify.connected ? (
                <Suspense fallback={<SpotifyPicturePlaceholder />}>
                  <SpotifyPicture />
                </Suspense>
              ) : null
            }
          />
        </Card>
      )}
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
