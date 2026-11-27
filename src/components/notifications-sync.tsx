"use client";

import { useEffect } from "react";
import { saveDevice } from "@/app/(app)/settings/notification-actions";

// If this device has notifications on, tells the server (once per visit)
// that it belongs to whoever is logged in now. So on a shared phone or
// computer, notifications follow the person using it.
export function NotificationsSync({ userId }: { userId: string }) {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("Notification" in window)) return;
    if (Notification.permission !== "granted") return;
    navigator.serviceWorker
      .getRegistration()
      .then(async (registration) => {
        const subscription = await registration?.pushManager.getSubscription();
        if (!subscription) return;
        const key = `radia:device-saved:${userId}`;
        if (readSession(key) === subscription.endpoint) return;
        const { ok } = await saveDevice(subscription.toJSON());
        if (ok) writeSession(key, subscription.endpoint);
      })
      .catch(() => {});
  }, [userId]);
  return null;
}

// Private windows can refuse storage; then it just saves each visit.
function readSession(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Not kept; no harm.
  }
}
