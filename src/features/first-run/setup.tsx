"use client";

import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { getPushPublicKey } from "@/features/notifications/actions";
import { loadOnboarding, loadPreferences, saveNotificationsAnswer, saveOnboarding } from "@/features/first-run/actions";
import { FirstSong } from "@/features/first-run/first-song";
import { shouldAskForNotifications } from "@/features/first-run/preferences";
import { HomeScreenStep, type HomeScreenStepDetails } from "@/features/first-run/home-screen-step";
import { NotificationsStep, type NotificationsStepDetails } from "@/features/first-run/notifications-step";
import { REMINDER_HOURS_BEFORE_REVEAL, REVEAL_SCHEDULE } from "@/config";
import { androidBrowserOf, appleDeviceName, inAppBrowserOf, iosBrowserOf, platformOf } from "@/features/first-run/device";
import {
  forgetShowAgain,
  homeScreenAdded,
  isOnboarded,
  isRunningAsApp,
  justAdded,
  markHomeScreenAdded,
  noteOnboarded,
  showAgainRequested,
  snooze,
  snoozedNow,
  walkthroughRequested,
} from "@/features/first-run/memory";
import { Walkthrough } from "@/features/first-run/walkthrough";
import { FullScreenWindow } from "@/features/first-run/window";
import { findDeviceState } from "@/features/notifications/push-device";
import { describeClock, weeklyTimesAround } from "@/features/reveal/weekly-time";

// The first-run setup, on Home: a full-screen window that helps each device
// (1) add Radia to its Home Screen and (2) turn on notifications.
//   - Step 1 shows in a phone's browser (Safari, Chrome…), each time Radia is
//     opened there, until it's on the Home Screen.
//   - Step 2 shows in the Home Screen app, or on a computer, while this
//     device has no notifications.
// So a device only ever needs one of them at a time. Each device keeps its
// own progress (src/features/first-run/memory.ts).
//
// Then, once per new account (src/features/first-run/onboarding.ts):
//   - the walkthrough, as soon as the device's step closes, or straight away
//     if it needs none;
//   - "Pick your first song", for the upcoming reveal.
// Settings' "Show the walkthrough" shows the walkthrough's cards alone.
//
// "Not now" and "Skip" always work, and if anything goes wrong all of this
// quietly stays out of the way.

type Step =
  | { kind: "home-screen"; details: HomeScreenStepDetails }
  | { kind: "notifications"; details: NotificationsStepDetails };

const HOUR = 60 * 60 * 1000;

// `force` opens it whatever this device or account has done before, as
// "Show the setup again" does (the Feed's notifications pill uses it), and
// `onClose` hears when it has closed, or if there turned out to be nothing
// to show.
// `accountId` lets this device remember whose onboarding is over.
export function FirstRunSetup({
  force = false,
  accountId,
  onClose,
}: { force?: boolean; accountId?: string; onClose?: () => void } = {}) {
  return (
    <SkipIfBroken onSkip={onClose}>
      <Setup force={force} accountId={accountId} onClose={onClose} />
    </SkipIfBroken>
  );
}

type Onboarding = Awaited<ReturnType<typeof loadOnboarding>>;

type View =
  | Step
  | { kind: "walkthrough"; replay: boolean; onboarding: Onboarding | null }
  | { kind: "first-song"; revealLabel: string };

function Setup({ force, accountId, onClose }: { force: boolean; accountId?: string; onClose?: () => void }) {
  const [view, setView] = useState<View | null>(null);
  // The latest onClose, without choosing the view again when it changes.
  const closed = useRef(onClose);
  useEffect(() => {
    closed.current = onClose;
  });
  // What follows the setup step that's showing: asked for while it shows, so
  // it's normally ready by the time the step closes.
  const following = useRef<{ asked: Promise<Onboarding>; ready: Onboarding | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    chooseView(force, accountId)
      .then(({ view: chosen, thenOnboarding }) => {
        if (cancelled) return;
        if (thenOnboarding) {
          const next: NonNullable<typeof following.current> = { asked: askOnboarding(accountId), ready: null };
          following.current = next;
          next.asked.then(
            (onboarding) => {
              next.ready = onboarding;
            },
            () => {},
          );
        }
        setView(chosen);
        if (!chosen) closed.current?.();
      })
      .catch((error: unknown) => {
        console.info("The first-run setup was skipped:", error);
        if (!cancelled) closed.current?.();
      })
      .finally(forgetShowAgain);
    return () => {
      cancelled = true;
      following.current = null;
    };
  }, [force, accountId]);

  function show(next: View | null) {
    setView(next);
    if (!next) closed.current?.();
  }

  // The device's step has closed. When Radia has just been added to the Home
  // Screen, they're about to open it there, and onboarding carries on there.
  function afterStep({ added }: { added: boolean }) {
    const next = following.current;
    following.current = null;
    if (added || !next) return show(null);
    if (next.ready) return show(viewFor(next.ready));
    setView(null);
    const waiting = { ...next };
    following.current = waiting;
    next.asked.then(
      (onboarding) => {
        if (following.current !== waiting) return; // Home has gone
        following.current = null;
        show(viewFor(onboarding));
      },
      () => closed.current?.(),
    );
  }

  if (!view) return null;
  if (view.kind === "walkthrough") {
    return (
      <Walkthrough
        key="walkthrough"
        replay={view.replay}
        onLeave={() => show(view.onboarding && afterWalkthrough(view.onboarding))}
      />
    );
  }
  if (view.kind === "first-song") {
    return (
      <FirstSong
        key="first-song"
        revealLabel={view.revealLabel}
        onNotNow={() => {
          remember("done");
          show(null);
        }}
        onFinish={() => show(null)}
      />
    );
  }
  return <SetupWindow key={view.kind} step={view} onClose={afterStep} />;
}

// Saving progress never gets in the way: at worst they see that part again.
function remember(progress: "first-song" | "done") {
  void saveOnboarding(progress).catch(() => {});
}

// Which part of onboarding the account is up to, remembering when it's over.
async function askOnboarding(accountId?: string): Promise<Onboarding> {
  const onboarding = await loadOnboarding();
  if (onboarding.over && accountId) noteOnboarded(accountId);
  return onboarding;
}

// What to show when Home opens, and whether onboarding follows it.
async function chooseView(force: boolean, accountId?: string): Promise<{ view: View | null; thenOnboarding: boolean }> {
  if (!force && walkthroughRequested()) {
    return { view: { kind: "walkthrough", replay: true, onboarding: null }, thenOnboarding: false };
  }
  const showAgain = force || showAgainRequested(); // "Show the setup again", from Settings
  const onboards = !showAgain && !justAdded() && !(accountId && isOnboarded(accountId));
  let step: Step | null = null;
  try {
    step = await chooseStep(showAgain);
  } catch (error) {
    // Onboarding doesn't depend on it.
    console.info("The first-run setup's step was skipped:", error);
  }
  if (step || !onboards) return { view: step, thenOnboarding: onboards };
  return { view: viewFor(await askOnboarding(accountId)), thenOnboarding: false };
}

// The part of onboarding the account is up to, if any.
function viewFor(onboarding: Onboarding): View | null {
  if (onboarding.step === "walkthrough") return { kind: "walkthrough", replay: false, onboarding };
  if (onboarding.step === "first-song") return { kind: "first-song", revealLabel: onboarding.revealLabel };
  // Only left out because they've picked meanwhile (on another device, say):
  // that's the question answered, so it doesn't come back next week.
  if (onboarding.hasPick) remember("done");
  return null;
}

// The walkthrough is over, finished or skipped: the first-song question,
// unless they already have a pick (then onboarding is done) or that couldn't
// be checked (then it may be asked another time).
function afterWalkthrough({ hasPick, revealLabel }: Onboarding): View | null {
  remember(hasPick ? "done" : "first-song");
  return hasPick === false ? { kind: "first-song", revealLabel } : null;
}

// Which step this device needs now, if any.
async function chooseStep(showAgain: boolean): Promise<Step | null> {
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

function SetupWindow({ step, onClose }: { step: Step; onClose: (how: { added: boolean }) => void }) {
  const turnedOn = useRef(false);
  const [addedBefore] = useState(homeScreenAdded);

  // "Maybe later" on the notifications step is also an answer, kept on the
  // account. Closing "You’re all set" isn't: they've just turned them on.
  function notNow() {
    snooze();
    if (step.kind === "notifications" && !turnedOn.current) void saveNotificationsAnswer("later").catch(() => {});
    // It may have been installed meanwhile, from here or the browser's menu.
    onClose({ added: step.kind === "home-screen" && !addedBefore && homeScreenAdded() });
  }

  function added() {
    markHomeScreenAdded();
    onClose({ added: true });
  }

  const label =
    step.kind === "home-screen" ? "Step 1 of 2" : step.details.platform === "desktop" ? null : "Step 2 of 2";

  return (
    <FullScreenWindow
      kind={step.kind}
      onBack={notNow}
      corner={label && <span className="text-[11px] font-semibold tracking-[1px] text-lilac uppercase">{label}</span>}
    >
      {step.kind === "home-screen" ? (
        <HomeScreenStep details={step.details} onAdded={added} onNotNow={notNow} />
      ) : (
        <NotificationsStep
          details={step.details}
          onTurnedOn={() => {
            turnedOn.current = true;
          }}
          onFinish={() => onClose({ added: false })}
          onNotNow={notNow}
        />
      )}
    </FullScreenWindow>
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
