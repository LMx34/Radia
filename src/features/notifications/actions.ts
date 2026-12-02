"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/features/auth/current-user";
import {
  getNotificationKeys,
  MESSAGES,
  NOTIFICATION_KINDS,
  sendNotifications,
  type NotificationKind,
} from "@/features/notifications/server";
import { createClient } from "@/lib/supabase/server";

// Notifications in Settings: turning them on and off for a device, the
// switches, and the test button. The database checks the details (only real
// notification services, only your own devices and switches).

export type DeviceDetails = { endpoint?: string; keys?: { p256dh?: string; auth?: string } };

async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

// Notifications on for this device: remembers its address as yours. (Also
// used quietly on each visit, so a shared device follows whoever's logged in.)
export async function saveDevice(device: DeviceDetails): Promise<{ ok: boolean }> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: String(device?.endpoint ?? ""),
    p_p256dh: String(device?.keys?.p256dh ?? ""),
    p_auth: String(device?.keys?.auth ?? ""),
  });
  if (error) console.error("Saving a device for notifications failed:", error.code, error.message);
  return { ok: !error };
}

// Notifications off for this device.
export async function removeDevice(endpoint: string): Promise<{ ok: boolean }> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_push_subscription", { p_endpoint: String(endpoint ?? "") });
  if (error) console.error("Removing a device failed:", error.code, error.message);
  return { ok: !error };
}

// One of the switches.
export async function setNotificationSwitch(kind: NotificationKind, on: boolean): Promise<{ ok: boolean }> {
  await requireUser();
  if (!NOTIFICATION_KINDS.includes(kind) || typeof on !== "boolean") return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_notification_setting", { p_kind: kind, p_on: on });
  if (error) console.error("Changing a notification switch failed:", error.code, error.message);
  return { ok: !error };
}

// The app's public key for notifications, which a browser needs to sign up a
// device (it's public, so it's fine to hand out). Null until notifications
// are set up for this database. Used by the first-run setup; Settings gets
// it with the page.
export async function getPushPublicKey(): Promise<string | null> {
  await requireUser();
  const keys = await getNotificationKeys().catch(() => null);
  return keys?.publicKey ?? null;
}

// "Send a test": a notification to all your devices. Says how many.
export async function sendTestNotification(): Promise<{ sent: number }> {
  const user = await requireUser();
  return { sent: await sendNotifications([user.id], "test", MESSAGES.test()) };
}
