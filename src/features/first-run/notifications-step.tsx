"use client";

import { useState } from "react";
import { sendTestNotification } from "@/features/notifications/actions";
import { AppIcon, BellIcon, NotificationArt, SettingsIcon } from "@/features/first-run/art";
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
import { saveNotificationsSetup } from "@/features/first-run/actions";
import type { NotificationsSetupChoice } from "@/features/first-run/preferences";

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
// The answer is kept on the account, so no device asks again: turning them on
// (or "I’ve already done this") saves "done", and "Don’t ask me again" saves
// "declined". "Maybe later" saves nothing.
export function NotificationsStep({
  details,
  onFinish,
  onNotNow,
}: {
  details: NotificationsStepDetails;
  onFinish: () => void;
  onNotNow: () => void;
}) {
  // Saving never gets in the way: if it fails, they're simply asked again.
  function remember(choice: NotificationsSetupChoice) {
    void saveNotificationsSetup(choice).catch(() => {});
  }

  function answer(choice: NotificationsSetupChoice) {
    remember(choice);
    onFinish();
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
      remember("done");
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
        <Actions onNotNow={onNotNow} notNowLabel="Maybe later" onNeverAsk={() => answer("declined")}>
          <StatusNote>{note}</StatusNote>
          <PrimaryButton onClick={() => void checkAgain()}>Done, check again</PrimaryButton>
          <SecondaryButton onClick={() => answer("done")}>I’ve already done this</SecondaryButton>
        </Actions>
      </>
    );
  }

  return (
    <>
      <div className="mt-6">
        <NotificationArt />
      </div>
      <StepTitle>Turn on notifications</StepTitle>
      <StepLead>
        We’ll nudge you at {reminder} on {day} if you haven’t picked a song, tell you at {reveal} when the songs
        drop, and let you know about friend requests.
      </StepLead>
      {details.platform === "iphone" && (
        <Callout>
          Your {details.device} only asks once, so tap <strong>Allow</strong> when it does.
        </Callout>
      )}
      <Actions onNotNow={onNotNow} notNowLabel="Maybe later" onNeverAsk={() => answer("declined")}>
        <StatusNote>{note}</StatusNote>
        <PrimaryButton onClick={() => void turnOn()} disabled={phase === "working"}>
          <BellIcon />
          {phase === "working" ? "One moment…" : "Turn on notifications"}
        </PrimaryButton>
        <SecondaryButton onClick={() => answer("done")}>I’ve already done this</SecondaryButton>
      </Actions>
    </>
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
