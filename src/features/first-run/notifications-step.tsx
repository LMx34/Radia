"use client";

import { Bebas_Neue } from "next/font/google";
import { useState, type ReactNode } from "react";
import { sendTestNotification } from "@/features/notifications/actions";
import {
  AppIcon,
  BellIcon,
  ClockIcon,
  MusicNoteIcon,
  NotificationArt,
  PersonPlusIcon,
  SettingsIcon,
} from "@/features/first-run/art";
import {
  Actions,
  Callout,
  Instruction,
  Instructions,
  PrimaryButton,
  SecondaryButton,
  StatusNote,
  StepLead,
  StepTitle,
} from "@/features/first-run/parts";
import type { Platform } from "@/features/first-run/device";
import { turnOnThisDevice } from "@/features/notifications/push-device";
import { saveNotificationsAnswer } from "@/features/first-run/actions";
import { checkPillDevice, pillDeclined, pillDeviceIsOn } from "@/features/first-run/pill-device";

// Bebas Neue, for this step's headline only (Lewis, 14 December 2026). It's
// loaded here rather than in the root layout, so only Home, where the setup
// shows, preloads it.
const bebasNeue = Bebas_Neue({ subsets: ["latin"], weight: "400" });

export type NotificationsStepDetails = {
  platform: Platform;
  device: "iPhone" | "iPad";
  publicKey: string;
  blocked: boolean; // notifications were already refused on this device
  // When the weekly ones arrive, from src/config.ts: "Sunday", "10am", "1pm".
  times: { day: string; reminder: string; reveal: string };
};

// Step 2 of the first-run setup: turn on notifications. Shown in the Home
// Screen app (or on a computer) when this device doesn't have them yet. The
// button does exactly what Settings' "Turn on notifications" does.
// The answer is kept on the account: turning them on saves "on", "Don’t ask me
// again" saves "declined" (no device asks again), and "Maybe later" saves
// "later" (in setup.tsx, as Esc does the same). "I’ve already done this"
// checks this device: on saves "on" and finishes, and otherwise it says so.
export function NotificationsStep({
  details,
  onTurnedOn,
  onFinish,
  onNotNow,
}: {
  details: NotificationsStepDetails;
  onTurnedOn?: () => void; // before "You’re all set" shows
  onFinish: () => void;
  onNotNow: () => void;
}) {
  // Saving never gets in the way: if it fails, they're simply asked again.
  function remember(answer: "on" | "declined") {
    void saveNotificationsAnswer(answer).catch(() => {});
  }

  function neverAsk() {
    remember("declined");
    pillDeclined();
    onFinish();
  }

  async function alreadyDone() {
    if (await checkPillDevice()) {
      remember("on");
      onFinish();
      return;
    }
    setNote("They’re not on for this device yet.");
  }

  const [phase, setPhase] = useState<"ask" | "working" | "blocked" | "done">(details.blocked ? "blocked" : "ask");
  const [note, setNote] = useState("");
  const [testSent, setTestSent] = useState(false);

  // Straight from the tap: the browser asks first (iPhones insist).
  async function turnOn() {
    setPhase("working");
    setNote("");
    const result = await turnOnThisDevice(details.publicKey);
    if (result === "on") {
      remember("on");
      pillDeviceIsOn();
      onTurnedOn?.();
      const { sent } = await sendTestNotification().catch(() => ({ sent: 0 }));
      setTestSent(sent > 0);
      setPhase("done");
      return;
    }
    if (result === "blocked") {
      setPhase("blocked");
      return;
    }
    setPhase("ask");
    setNote(
      result === "off"
        ? "No answer yet. Tap the button again when you’re ready."
        : "Couldn’t turn on notifications. Please try again, or skip this for now.",
    );
  }

  // "Done, check again", after allowing them in the device's settings.
  async function checkAgain() {
    let permission: NotificationPermission = "denied";
    try {
      permission = Notification.permission;
    } catch {
      // Can't tell; treat it as still blocked.
    }
    if (permission === "granted") return turnOn();
    if (permission === "default") {
      setPhase("ask");
      setNote("");
      return;
    }
    setNote("Notifications are still blocked. Follow the steps above, then try again.");
  }

  const { day, reminder, reveal } = details.times;

  if (phase === "done") {
    return (
      <>
        <div className="mt-6">
          <NotificationArt />
        </div>
        <StepTitle>You’re all set</StepTitle>
        <StepLead>
          {testSent
            ? "We’ve sent you a test notification. It should pop up in a moment."
            : `Notifications are on for this ${details.platform === "desktop" ? "computer" : details.device}.`}
        </StepLead>
        <Actions>
          <PrimaryButton onClick={onFinish}>Start using Radia</PrimaryButton>
        </Actions>
      </>
    );
  }

  if (phase === "blocked") {
    return (
      <>
        <div className="mx-auto mt-6 grid size-20 place-items-center rounded-[18px] bg-surface-raised text-text-2 shadow-xl shadow-black/40 [&_svg]:size-10">
          <BellIcon />
        </div>
        <StepTitle>Notifications are blocked</StepTitle>
        <StepLead>You can still turn them on. It takes a few taps:</StepLead>
        <BlockedSteps platform={details.platform} device={details.device} />
        <Actions onNotNow={onNotNow} notNowLabel="Maybe later" onNeverAsk={neverAsk}>
          <StatusNote>{note}</StatusNote>
          <PrimaryButton onClick={() => void checkAgain()}>Done, check again</PrimaryButton>
          <SecondaryButton onClick={() => void alreadyDone()}>I’ve already done this</SecondaryButton>
        </Actions>
      </>
    );
  }

  return (
    <>
      {/* The setup window focuses the title (#setup-title) when it opens. On a
          phone it reads RADIA WORKS / BETTER WITH / NOTIFICATIONS / ON: 6em
          is too narrow for a third word on the first line. */}
      <h2
        id="setup-title"
        tabIndex={-1}
        className={`${bebasNeue.className} mx-auto mt-0 max-w-[6em] text-center text-[48px] leading-[0.95] tracking-[0.02em] uppercase outline-none`}
      >
        Radia works better with notifications
        <br />
        <span className="text-lilac">on</span>
      </h2>
      <div className="mt-3">
        <NotificationArt wide />
      </div>
      <ul className="mt-3 flex flex-col gap-1.5">
        <WhatYouGet icon={<ClockIcon />} tone="rose">
          A nudge at {reminder} {day} if you haven’t picked
        </WhatYouGet>
        <WhatYouGet icon={<MusicNoteIcon />}>The moment the songs drop at {reveal}</WhatYouGet>
        <WhatYouGet icon={<PersonPlusIcon />}>Friend requests and comments on your song</WhatYouGet>
      </ul>
      {details.platform === "iphone" && (
        <Callout>
          Your {details.device} only asks once, so tap <strong>Allow</strong> when it does.
        </Callout>
      )}
      <Actions onNotNow={onNotNow} notNowLabel="Maybe later" onNeverAsk={neverAsk} space="none">
        <StatusNote>{note}</StatusNote>
        <PrimaryButton onClick={() => void turnOn()} disabled={phase === "working"}>
          <BellIcon />
          {phase === "working" ? "One moment…" : "Turn on notifications"}
        </PrimaryButton>
        <SecondaryButton onClick={() => void alreadyDone()}>I’ve already done this</SecondaryButton>
      </Actions>
    </>
  );
}

// One thing notifications bring, with its icon on a 36px tile: rose for the
// Sunday nudge (urgency), lilac for the rest.
function WhatYouGet({ icon, tone = "lilac", children }: { icon: ReactNode; tone?: "lilac" | "rose"; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3 text-sm leading-snug text-text">
      <span
        className={`grid size-9 shrink-0 place-items-center rounded-[10px] ${tone === "rose" ? "bg-rose-tint text-rose" : "bg-lilac-tint text-lilac"}`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 text-balance">{children}</span>
    </li>
  );
}

function BlockedSteps({ platform, device }: { platform: Platform; device: "iPhone" | "iPad" }) {
  if (platform === "iphone") {
    return (
      <Instructions>
        <Instruction icon={<SettingsIcon />}>
          Open your {device}’s <strong>Settings</strong> app.
        </Instruction>
        <Instruction icon={<AppIcon size={26} />}>
          Tap <strong>Notifications</strong>, then <strong>Radia</strong>.
        </Instruction>
        <Instruction icon={<BellIcon />}>
          Switch on <strong>Allow Notifications</strong>, then come back here.
        </Instruction>
      </Instructions>
    );
  }
  if (platform === "android") {
    return (
      <Instructions>
        <Instruction icon={<AppIcon size={26} />}>
          Touch and hold the <strong>Radia</strong> icon on your Home Screen, then tap <strong>App info</strong>.
        </Instruction>
        <Instruction icon={<BellIcon />}>
          Tap <strong>Notifications</strong> and switch them on, then come back here.
        </Instruction>
      </Instructions>
    );
  }
  return (
    <Instructions>
      <Instruction icon={<SettingsIcon />}>
        Click the icon at the left of the address bar (a padlock or sliders).
      </Instruction>
      <Instruction icon={<BellIcon />}>
        Set <strong>Notifications</strong> to <strong>Allow</strong>, then come back here.
      </Instruction>
    </Instructions>
  );
}
