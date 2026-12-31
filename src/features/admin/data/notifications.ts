import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { NotificationStats } from "../notifications";
import { loadRows } from "./call";

// How many people have notifications on, what the rest answered, their
// devices, and the kinds they've switched off. Totals only.
export async function loadNotificationStats(): Promise<NotificationStats> {
  // Always exactly one row.
  const [row] = await loadRows(await createClient(), "the notification figures", "admin_notification_stats", undefined as never);
  return {
    people: row.people,
    confirmed: row.confirmed,
    later: row.later,
    declined: row.declined,
    noAnswer: row.no_answer,
    lost: row.lost,
    devices: { apple: row.devices_apple, google: row.devices_google, other: row.devices_other },
    switchedOff: {
      reminder: row.off_reminder,
      reveal: row.off_reveal,
      friend_request: row.off_friend_request,
      request_accepted: row.off_request_accepted,
      comment: row.off_comment,
      mix: row.off_mix,
    },
  };
}
