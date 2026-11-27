// Notifications on this device, in the browser: how they stand, and turning
// them on or off. Shared by Settings and the first-run setup, so both do
// exactly the same thing. (The server side is in
// src/app/(app)/settings/notification-actions.ts.)
import { removeDevice, saveDevice } from "@/app/(app)/settings/notification-actions";

// How notifications stand on this device:
//   checking           still finding out
//   unsupported        this browser can't do notifications
//   needs-home-screen  an iPhone or iPad where Radia isn't on the Home Screen yet
//   needs-update       an iPhone or iPad that's too old (iOS 16.4 is needed)
//   blocked            notifications were refused for Radia
//   off / on           ready, and whether they're on
export type DeviceState = "checking" | "unsupported" | "needs-home-screen" | "needs-update" | "blocked" | "off" | "on";

export async function findDeviceState(): Promise<Exclude<DeviceState, "checking">> {
  const apple =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
  const onHomeScreen =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

  if (!supported) {
    if (apple) return onHomeScreen ? "needs-update" : "needs-home-screen";
    return "unsupported";
  }
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission !== "granted") return "off";
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    return (await registration?.pushManager.getSubscription()) ? "on" : "off";
  } catch {
    return "off";
  }
}

// Turns notifications on for this device: asks, then registers this device
// with the browser's notification service and saves it as yours.
// Call it straight from a tap: asking must come first (iPhones insist).
// Says how it went: "on", "blocked" (they said no), "off" (no answer) or
// "failed".
export async function turnOnThisDevice(publicKey: string): Promise<"on" | "blocked" | "off" | "failed"> {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
    const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    await navigator.serviceWorker.ready;
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(publicKey),
      }));
    const { ok } = await saveDevice(subscription.toJSON());
    if (!ok) {
      await subscription.unsubscribe().catch(() => {});
      return "failed";
    }
    return "on";
  } catch (error) {
    console.error("Turning on notifications failed:", error);
    return "failed";
  }
}

// Turns notifications off for this device. Says whether that worked.
export async function turnOffThisDevice(): Promise<boolean> {
  try {
    const subscription = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (subscription) {
      await removeDevice(subscription.endpoint);
      await subscription.unsubscribe();
    }
    return true;
  } catch (error) {
    console.error("Turning off notifications failed:", error);
    return false;
  }
}

// The app's public key, as the bytes the browser wants.
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index);
  return bytes;
}
