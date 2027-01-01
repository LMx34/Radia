"use client";

import { useEffect, useId, useState } from "react";
import { saveNotificationsAnswer } from "@/features/first-run/actions";
import { pillDeclined } from "@/features/first-run/pill-device";
import { sendTestNotification, setNotificationSwitch } from "@/features/notifications/actions";
import type { NotificationKind } from "@/features/notifications/server";
import { findDeviceState, turnOffThisDevice, turnOnThisDevice, type DeviceState } from "@/features/notifications/push-device";

export type NotificationSwitches = Record<NotificationKind, boolean>;

const SWITCHES: { kind: NotificationKind; label: string; hint: (times: Times) => string }[] = [
  {
    kind: "reminder",
    label: "Pick reminders",
    hint: (times) => `${times.lastCall} and ${times.reminder}, if you haven’t picked a song yet`,
  },
  { kind: "reveal", label: "The reveal", hint: (times) => `${times.reveal}, when everyone’s songs are out` },
  { kind: "friend_request", label: "Friend requests", hint: () => "When someone sends you a friend request" },
  { kind: "request_accepted", label: "Accepted requests", hint: () => "When someone accepts your friend request" },
  { kind: "comment", label: "Comments on your song", hint: () => "When someone comments on your song" },
  { kind: "golden_record", label: "Golden records", hint: () => "When someone makes your song their golden record" },
  { kind: "mix", label: "Midweek Mix", hint: () => "When the Midweek Mix opens and closes" },
];

type Times = { lastCall: string; reminder: string; reveal: string }; // e.g. "Saturday 1pm", "Sunday 10am", "Sunday 1pm"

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

  // The same steps as the first-run setup's button (src/features/notifications/push-device.ts).
  async function turnOn() {
    setBusy(true);
    setNote("");
    const result = await turnOnThisDevice(publicKey ?? "");
    if (result === "on") {
      setDevice("on");
      void saveNotificationsAnswer("on").catch(() => {});
      setNote("Done! Tap “Send a test” to try one.");
    } else if (result === "failed") {
      setNote("Couldn’t turn on notifications. Please try again.");
    } else {
      setDevice(result);
    }
    setBusy(false);
  }

  async function turnOff() {
    setBusy(true);
    setNote("");
    if (await turnOffThisDevice()) {
      setDevice("off");
      // Turned off on purpose, so the setup and the Feed don't ask again.
      void saveNotificationsAnswer("declined").catch(() => {});
      pillDeclined(); // a Feed already loaded in this tab
    } else setNote("Couldn’t turn off notifications. Please try again.");
    setBusy(false);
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
      <div className="mt-1 text-sm text-balance text-text-muted">
        <DeviceMessage device={device} ready={Boolean(publicKey)} />
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {publicKey && device === "off" && (
          <button
            type="button"
            onClick={turnOn}
            disabled={busy}
            className="rounded-full bg-lilac px-5 py-2.5 font-semibold text-on-lilac transition hover:bg-lilac-hover disabled:opacity-60"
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
              className="min-h-11 rounded-full bg-lilac px-4 text-sm font-semibold text-on-lilac transition hover:bg-lilac-hover disabled:opacity-60"
            >
              Send a test
            </button>
            <button
              type="button"
              onClick={turnOff}
              disabled={busy}
              className="min-h-11 rounded-full border border-line-strong px-4 text-sm font-medium text-text transition hover:bg-surface-raised disabled:opacity-60"
            >
              Turn off on this device
            </button>
          </>
        )}
      </div>
      <p aria-live="polite" className="mt-2 min-h-5 text-sm font-medium text-text-2">
        {note}
      </p>

      <h3 className="mt-4 text-[11px] font-semibold tracking-[1px] text-lilac uppercase">What to send</h3>
      <p className="mt-1 text-xs text-text-muted">These apply on all your devices.</p>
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
        <span id={`${id}-hint`} className="block text-sm text-text-muted">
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
        // The track is 28px tall; the ::before layer makes the tap area 44px.
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors before:absolute before:-inset-x-1 before:-inset-y-2 before:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac ${
          on ? "bg-lilac" : "bg-surface-raised ring-1 ring-line-strong"
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-block size-5 rounded-full shadow transition-transform motion-reduce:transition-none ${
            on ? "translate-x-6 bg-bg" : "translate-x-1 bg-text-muted"
          }`}
        />
      </button>
    </div>
  );
}
