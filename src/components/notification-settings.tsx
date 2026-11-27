"use client";

import { useEffect, useId, useState } from "react";
import {
  removeDevice,
  saveDevice,
  sendTestNotification,
  setNotificationSwitch,
} from "@/app/(app)/settings/notification-actions";
import type { NotificationKind } from "@/lib/notifications";

export type NotificationSwitches = Record<NotificationKind, boolean>;

// How notifications stand on this device:
//   checking           still finding out
//   unsupported        this browser can't do notifications
//   needs-home-screen  an iPhone or iPad where Radia isn't on the Home Screen yet
//   needs-update       an iPhone or iPad that's too old (iOS 16.4 is needed)
//   blocked            notifications were refused for Radia
//   off / on           ready, and whether they're on
type DeviceState = "checking" | "unsupported" | "needs-home-screen" | "needs-update" | "blocked" | "off" | "on";

const SWITCHES: { kind: NotificationKind; label: string; hint: (times: Times) => string }[] = [
  { kind: "reminder", label: "Sunday reminder", hint: (times) => `${times.reminder}, if you haven’t picked a song yet` },
  { kind: "reveal", label: "The reveal", hint: (times) => `${times.reveal}, when everyone’s songs are out` },
  { kind: "friend_request", label: "Friend requests", hint: () => "When someone sends you a friend request" },
  { kind: "request_accepted", label: "Accepted requests", hint: () => "When someone accepts your friend request" },
];

type Times = { reminder: string; reveal: string }; // e.g. "Sunday 10am", "Sunday 1pm"

// Settings, Notifications: turn them on for this device (the phone asks
// first), send a test, and choose which kinds you get (on all your devices).
export function NotificationSettings({
  publicKey,
  switches: initialSwitches,
  times,
}: {
  publicKey: string | null;
  switches: NotificationSwitches;
  times: Times;
}) {
  const [device, setDevice] = useState<DeviceState>("checking");
  const [switches, setSwitches] = useState(initialSwitches);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    let cancelled = false;
    findDeviceState().then((state) => {
      if (!cancelled) setDevice(state);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function turnOn() {
    setBusy(true);
    setNote("");
    try {
      // Asking must come first, straight from the tap (iPhones insist).
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setDevice(permission === "denied" ? "blocked" : "off");
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes(publicKey ?? ""),
        }));
      const { ok } = await saveDevice(subscription.toJSON());
      if (!ok) {
        await subscription.unsubscribe().catch(() => {});
        setNote("Couldn’t turn on notifications. Please try again.");
        return;
      }
      setDevice("on");
      setNote("Done! Tap “Send a test” to try one.");
    } catch (error) {
      console.error("Turning on notifications failed:", error);
      setNote("Couldn’t turn on notifications. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setNote("");
    try {
      const subscription = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (subscription) {
        await removeDevice(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setDevice("off");
    } catch (error) {
      console.error("Turning off notifications failed:", error);
      setNote("Couldn’t turn off notifications. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    setNote("");
    try {
      const { sent } = await sendTestNotification();
      setNote(
        sent > 0
          ? "Sent! It should pop up in a moment."
          : "Couldn’t reach this device. Try turning notifications off and on again.",
      );
    } catch {
      setNote("Couldn’t send a test. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function flip(kind: NotificationKind, on: boolean) {
    setSwitches((current) => ({ ...current, [kind]: on }));
    const { ok } = await setNotificationSwitch(kind, on).catch(() => ({ ok: false }));
    if (!ok) {
      setSwitches((current) => ({ ...current, [kind]: !on }));
      setNote("That didn’t save. Please try again.");
    }
  }

  return (
    <section aria-labelledby="notifications-heading" data-device-state={device}>
      <h2 id="notifications-heading" className="text-lg font-semibold">
        Notifications
      </h2>
      <div className="mt-1 text-sm text-balance text-mist">
        <DeviceMessage device={device} ready={Boolean(publicKey)} />
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {publicKey && device === "off" && (
          <button
            type="button"
            onClick={turnOn}
            disabled={busy}
            className="rounded-full bg-lilac px-5 py-2.5 font-semibold text-night transition hover:bg-lilac-soft disabled:opacity-60"
          >
            {busy ? "One moment…" : "Turn on notifications"}
          </button>
        )}
        {device === "on" && (
          <>
            <button
              type="button"
              onClick={sendTest}
              disabled={busy}
              className="rounded-full bg-lilac px-4 py-2 text-sm font-semibold text-night transition hover:bg-lilac-soft disabled:opacity-60"
            >
              Send a test
            </button>
            <button
              type="button"
              onClick={turnOff}
              disabled={busy}
              className="rounded-full border border-lilac/40 px-4 py-2 text-sm font-semibold text-lilac transition hover:bg-lilac/10 disabled:opacity-60"
            >
              Turn off on this device
            </button>
          </>
        )}
      </div>
      <p aria-live="polite" className="mt-2 min-h-5 text-sm font-medium text-lilac-soft">
        {note}
      </p>

      <h3 className="mt-4 text-sm font-semibold tracking-wider text-mist uppercase">What to send</h3>
      <p className="mt-1 text-xs text-mist">These apply on all your devices.</p>
      <ul className="mt-1 divide-y divide-lilac/10">
        {SWITCHES.map(({ kind, label, hint }) => (
          <li key={kind}>
            <Switch
              kind={kind}
              label={label}
              hint={hint(times)}
              on={switches[kind]}
              onChange={(on) => void flip(kind, on)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function DeviceMessage({ device, ready }: { device: DeviceState; ready: boolean }) {
  if (!ready) return <p>Notifications aren’t ready yet. Please check back soon.</p>;
  switch (device) {
    case "checking":
      return <p>Checking this device…</p>;
    case "unsupported":
      return <p>This browser can’t show notifications. Try Radia in Chrome, Edge, Firefox or Safari.</p>;
    case "needs-home-screen":
      return (
        <p>
          On iPhone, notifications only work once Radia is on your Home Screen. In Safari, tap the Share
          button, then “Add to Home Screen”. Open Radia from there and come back to Settings.
        </p>
      );
    case "needs-update":
      return <p>Notifications need iOS 16.4 or later. Update this device in its Settings app, then come back here.</p>;
    case "blocked":
      return (
        <p>
          Notifications are blocked for Radia on this device. Allow them in your phone’s or browser’s
          settings, then come back here.
        </p>
      );
    case "off":
      return <p>Notifications are off on this device.</p>;
    case "on":
      return <p>Notifications are on for this device.</p>;
  }
}

function Switch({
  kind,
  label,
  hint,
  on,
  onChange,
}: {
  kind: NotificationKind;
  label: string;
  hint: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <span className="min-w-0">
        <span id={`${id}-label`} className="block font-medium">
          {label}
        </span>
        <span id={`${id}-hint`} className="block text-sm text-mist">
          {hint}
        </span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
        data-switch={kind}
        onClick={() => onChange(!on)}
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac ${
          on ? "bg-lilac" : "bg-grape ring-1 ring-lilac/30"
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-block size-5 rounded-full shadow transition-transform motion-reduce:transition-none ${
            on ? "translate-x-6 bg-night" : "translate-x-1 bg-mist"
          }`}
        />
      </button>
    </div>
  );
}

// Works out how notifications stand on this device.
async function findDeviceState(): Promise<DeviceState> {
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

// The app's public key, as the bytes the browser wants.
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index);
  return bytes;
}
