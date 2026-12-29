"use client";

import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { getPushPublicKey } from "@/features/notifications/actions";
import { loadPreferences, saveNotificationsAnswer } from "@/features/first-run/actions";
import { shouldAskForNotifications } from "@/features/first-run/preferences";
import { HomeScreenStep, type HomeScreenStepDetails } from "@/features/first-run/home-screen-step";
import { NotificationsStep, type NotificationsStepDetails } from "@/features/first-run/notifications-step";
import { REMINDER_HOURS_BEFORE_REVEAL, REVEAL_SCHEDULE } from "@/config";
import { androidBrowserOf, appleDeviceName, inAppBrowserOf, iosBrowserOf, platformOf } from "@/features/first-run/device";
import {
  forgetShowAgain,
  homeScreenAdded,
  isRunningAsApp,
  markHomeScreenAdded,
  showAgainRequested,
  snooze,
  snoozedNow,
} from "@/features/first-run/memory";
import { findDeviceState } from "@/features/notifications/push-device";
import { describeClock, weeklyTimesAround } from "@/features/reveal/weekly-time";

// The first-run setup, on Home: a full-screen window that helps each device
// (1) add Radia to its Home Screen and (2) turn on notifications.
//   - Step 1 shows in a phone's browser (Safari, Chrome…), each time Radia is
//     opened there, until it's on the Home Screen.
//   - Step 2 shows in the Home Screen app, or on a computer, while this
//     device has no notifications.
// So a device only ever needs one of them at a time. Each device keeps its
// own progress (src/features/first-run/memory.ts). "Not now" always works, and if
// anything goes wrong the setup quietly stays out of the way.

type Step =
  | { kind: "home-screen"; details: HomeScreenStepDetails }
  | { kind: "notifications"; details: NotificationsStepDetails };

const HOUR = 60 * 60 * 1000;

// `force` opens it whatever this device or account has done before, as
// "Show the setup again" does (the Feed's notifications pill uses it), and
// `onClose` hears when it has closed, or if there turned out to be nothing
// to show.
export function FirstRunSetup({ force = false, onClose }: { force?: boolean; onClose?: () => void } = {}) {
  return (
    <SkipIfBroken onSkip={onClose}>
      <Setup force={force} onClose={onClose} />
    </SkipIfBroken>
  );
}

function Setup({ force, onClose }: { force: boolean; onClose?: () => void }) {
  const [step, setStep] = useState<Step | null>(null);
  // The latest onClose, without choosing the step again when it changes.
  const closed = useRef(onClose);
  useEffect(() => {
    closed.current = onClose;
  });

  useEffect(() => {
    let cancelled = false;
    chooseStep(force)
      .then(
        (chosen) => {
          if (cancelled) return;
          setStep(chosen);
          if (!chosen) closed.current?.();
        },
        (error: unknown) => {
          console.info("The first-run setup was skipped:", error);
          if (!cancelled) closed.current?.();
        },
      )
      .finally(forgetShowAgain);
    return () => {
      cancelled = true;
    };
  }, [force]);

  if (!step) return null;
  return (
    <SetupWindow
      step={step}
      onClose={() => {
        setStep(null);
        closed.current?.();
      }}
    />
  );
}

// Which step this device needs now, if any.
async function chooseStep(force: boolean): Promise<Step | null> {
  const showAgain = force || showAgainRequested(); // "Show the setup again", from Settings
  const now = Date.now();

  const userAgent = navigator.userAgent;
  const touch = navigator.maxTouchPoints ?? 0;
  const platform = platformOf(userAgent, touch);
  const device = appleDeviceName(userAgent, touch);
  const app = isRunningAsApp();

  // Step 1: in a phone's browser.
  if (!app && platform !== "desktop") {
    if (!showAgain && (homeScreenAdded() || snoozedNow(now, "home-screen"))) return null;
    return {
      kind: "home-screen",
      details: {
        platform,
        inApp: inAppBrowserOf(userAgent, touch),
        device,
        iosBrowser: iosBrowserOf(userAgent),
        androidBrowser: androidBrowserOf(userAgent),
      },
    };
  }

  // Step 2: in the Home Screen app, or on a computer.
  if (!app && inAppBrowserOf(userAgent, touch)) return null;
  if (!showAgain && snoozedNow(now, "notifications")) return null;
  const state = await findDeviceState();
  if (state !== "off" && state !== "blocked" && !(showAgain && state === "on")) return null;
  // The account may have said "Don’t ask me again", on any device.
  // Preferences that can't be loaded come back as {}: ask as usual.
  if (!showAgain && !shouldAskForNotifications(await loadPreferences())) return null;
  const publicKey = await getPushPublicKey();
  if (!publicKey) return null;

  // When the weekly ones come, from the real schedule in src/config.ts.
  const zone = REVEAL_SCHEDULE.timeZone;
  const { next } = weeklyTimesAround(now, REVEAL_SCHEDULE);
  const reminderAt = next - REMINDER_HOURS_BEFORE_REVEAL * HOUR;
  return {
    kind: "notifications",
    details: {
      platform,
      device,
      publicKey,
      blocked: state === "blocked",
      times: {
        day: new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "long" }).format(reminderAt),
        reminder: describeClock(reminderAt, zone),
        reveal: describeClock(next, zone),
      },
    },
  };
}

function SetupWindow({ step, onClose }: { step: Step; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const turnedOn = useRef(false);

  // A "modal" window: the page behind can't be used or scrolled until it's
  // closed. (Esc, or the phone's back gesture, counts as "Not now".)
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    try {
      if (!element.open) element.showModal();
    } catch {
      element.setAttribute("open", "");
    }
    // Start at the top, on the title (the browser would otherwise focus the
    // first button, at the bottom, and scroll down to it).
    element.querySelector<HTMLElement>("#setup-title")?.focus({ preventScroll: true });
    element.scrollTop = 0;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = overflow;
      if (element.open) element.close();
    };
  }, []);

  // "Maybe later" on the notifications step is also an answer, kept on the
  // account. Closing "You’re all set" isn't: they've just turned them on.
  function notNow() {
    snooze();
    if (step.kind === "notifications" && !turnedOn.current) void saveNotificationsAnswer("later").catch(() => {});
    onClose();
  }

  function added() {
    markHomeScreenAdded();
    onClose();
  }

  const label =
    step.kind === "home-screen" ? "Step 1 of 2" : step.details.platform === "desktop" ? null : "Step 2 of 2";

  return (
    <dialog
      ref={dialog}
      aria-labelledby="setup-title"
      data-setup-step={step.kind}
      onCancel={(event) => {
        event.preventDefault();
        notNow();
      }}
      // On the "dusk sky", as on Home.
      className="fixed inset-0 m-0 h-dvh bg-bg bg-sky max-h-none w-full max-w-none overflow-y-auto overscroll-contain border-0 p-0 text-text backdrop:bg-bg"
    >
      <div
        data-setup-panel
        className="mx-auto flex min-h-full w-full max-w-md flex-col px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] motion-safe:animate-rise-in"
      >
        <div className="flex items-center justify-between">
          <span aria-hidden="true" className="font-script text-[34px] leading-normal text-wordmark">
            Radia
          </span>
          {label && <span className="text-[11px] font-semibold tracking-[1px] text-lilac uppercase">{label}</span>}
        </div>
        {step.kind === "home-screen" ? (
          <HomeScreenStep details={step.details} onAdded={added} onNotNow={notNow} />
        ) : (
          <NotificationsStep
            details={step.details}
            onTurnedOn={() => {
              turnedOn.current = true;
            }}
            onFinish={onClose}
            onNotNow={notNow}
          />
        )}
      </div>
    </dialog>
  );
}

// If the setup ever breaks while showing, it disappears and the app carries
// on as normal.
class SkipIfBroken extends Component<{ children: ReactNode; onSkip?: () => void }, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  componentDidCatch(error: unknown) {
    console.info("The first-run setup was skipped:", error);
    this.props.onSkip?.();
  }

  render() {
    return this.state.broken ? null : this.props.children;
  }
}
