"use client";

import { useState, useSyncExternalStore } from "react";
import {
  CopyLinkButton,
  describeInAppBrowser,
  OpenInBrowserHint,
  properBrowserName,
} from "@/features/first-run/in-app-browser-notice";
import {
  AddIcon,
  AppIcon,
  CompassIcon,
  HomeScreenArt,
  InstallIcon,
  MenuIcon,
  MoreIcon,
  ShareIcon,
  SwitchOnIcon,
} from "@/features/first-run/art";
import {
  Actions,
  Callout,
  Hint,
  Instruction,
  Instructions,
  PrimaryButton,
  SecondaryButton,
  StatusNote,
  StepLead,
  StepTitle,
} from "@/features/first-run/parts";
import type { AndroidBrowser, IosBrowser } from "@/features/first-run/device";
import { currentInstallOffer, forgetInstallOffer, onInstallOfferChange } from "@/features/first-run/memory";

export type HomeScreenStepDetails = {
  platform: "iphone" | "android";
  inApp: string | null; // the app whose built-in browser this is
  device: "iPhone" | "iPad";
  iosBrowser: IosBrowser;
  androidBrowser: AndroidBrowser;
};

const WHY = "Radia works best from your Home Screen: it opens like an app and can tell you when the songs drop.";

// Step 1 of the first-run setup: add Radia to the Home Screen. Shown in a
// phone's browser, never in the Home Screen app itself.
export function HomeScreenStep({
  details,
  onAdded,
  onNotNow,
}: {
  details: HomeScreenStepDetails;
  onAdded: () => void;
  onNotNow: () => void;
}) {
  if (details.inApp) return <OpenInBrowser details={details} onNotNow={onNotNow} />;
  if (details.platform === "android") {
    return <AndroidInstall browser={details.androidBrowser} onAdded={onAdded} onNotNow={onNotNow} />;
  }
  return <IphoneSteps details={details} onAdded={onAdded} onNotNow={onNotNow} />;
}

// An app's built-in browser (Instagram's, say) can't add to the Home Screen.
function OpenInBrowser({ details, onNotNow }: { details: HomeScreenStepDetails; onNotNow: () => void }) {
  const browser = properBrowserName(details.platform);
  return (
    <>
      <div className="mx-auto mt-6 grid size-20 place-items-center rounded-[18px] bg-surface-raised text-text-2 shadow-xl shadow-black/40 [&_svg]:size-10">
        {details.platform === "android" ? <MenuIcon /> : <CompassIcon />}
      </div>
      <StepTitle>Open Radia in {browser}</StepTitle>
      <StepLead>
        You’re in {describeInAppBrowser(details.inApp ?? "an app")}, which can’t add Radia to your Home Screen or
        send you notifications.
      </StepLead>
      <Instructions>
        <Instruction icon={details.platform === "android" ? <MenuIcon /> : <MoreIcon />}>
          <OpenInBrowserHint platform={details.platform} />
        </Instruction>
        <Instruction icon={<AddIcon />}>Then add Radia to your Home Screen from {browser}.</Instruction>
      </Instructions>
      <Callout>Can’t find it? Copy the link and paste it into {browser}’s address bar.</Callout>
      <Actions onNotNow={onNotNow}>
        <CopyLinkButton primary />
      </Actions>
    </>
  );
}

function IphoneSteps({
  details,
  onAdded,
  onNotNow,
}: {
  details: HomeScreenStepDetails;
  onAdded: () => void;
  onNotNow: () => void;
}) {
  const safari = details.iosBrowser === "safari";
  const browserName = safari ? "Safari" : "this browser";
  return (
    <>
      <div className="mt-6">
        <HomeScreenArt />
      </div>
      <StepTitle>Add Radia to your Home Screen</StepTitle>
      <StepLead>{WHY}</StepLead>
      <Callout>
        Heads up: you’ll log in once more inside the app, because it doesn’t share {browserName}’s login.
      </Callout>
      <Instructions>
        {safari ? (
          <Instruction icon={<MoreIcon />}>
            Tap <strong>⋯</strong> next to the address bar, then <strong>Share</strong>.
            <Hint>
              On older iPhones, tap the Share button{" "}
              <ShareIcon className="inline size-4 -translate-y-0.5" /> instead.
            </Hint>
          </Instruction>
        ) : (
          <Instruction icon={<ShareIcon />}>
            Tap the <strong>Share</strong> button. It’s in the address bar or the browser’s menu.
          </Instruction>
        )}
        <Instruction icon={<AddIcon />}>
          Scroll down and tap <strong>Add to Home Screen</strong>.
        </Instruction>
        <Instruction icon={<SwitchOnIcon />}>
          Keep <strong>Open as Web App</strong> switched on, then tap <strong>Add</strong>.
        </Instruction>
        <Instruction icon={<AppIcon size={26} />}>
          Open <strong>Radia</strong> from your Home Screen and log in.
        </Instruction>
      </Instructions>
      <p className="mt-4 text-center text-sm text-balance text-text-muted">
        Can’t see “Add to Home Screen”? You may be in another app’s browser: open this page in Safari first.
      </p>
      <Actions onNotNow={onNotNow}>
        <SecondaryButton onClick={onAdded}>I’ve added it</SecondaryButton>
      </Actions>
    </>
  );
}

const noOffer = () => null;

function AndroidInstall({
  browser,
  onAdded,
  onNotNow,
}: {
  browser: AndroidBrowser;
  onAdded: () => void;
  onNotNow: () => void;
}) {
  // Chrome's offer to install, once it arrives (see src/features/first-run/memory.ts).
  const offer = useSyncExternalStore(onInstallOfferChange, currentInstallOffer, noOffer);
  const [phase, setPhase] = useState<"ask" | "installing" | "installed">("ask");
  const [note, setNote] = useState("");

  async function install() {
    if (!offer) return;
    setPhase("installing");
    setNote("");
    try {
      await offer.prompt();
      const { outcome } = await offer.userChoice;
      forgetInstallOffer();
      if (outcome === "accepted") {
        setPhase("installed");
        return;
      }
      setNote("No problem. You can install Radia any time from the browser’s menu.");
    } catch {
      forgetInstallOffer();
      setNote("That didn’t work here. Follow the steps instead.");
    }
    setPhase("ask");
  }

  if (phase === "installed") {
    return (
      <>
        <div className="mt-6">
          <HomeScreenArt />
        </div>
        <StepTitle>Radia is installed</StepTitle>
        <StepLead>Open it from your Home Screen to finish setting up.</StepLead>
        <Actions>
          <PrimaryButton onClick={onAdded}>Done</PrimaryButton>
        </Actions>
      </>
    );
  }

  return (
    <>
      <div className="mt-6">
        <HomeScreenArt />
      </div>
      <StepTitle>{offer ? "Install Radia" : "Add Radia to your Home Screen"}</StepTitle>
      <StepLead>{WHY}</StepLead>
      {!offer && (
        <Instructions>
          <Instruction icon={<MenuIcon />}>{menuStep(browser)}</Instruction>
          <Instruction icon={<AddIcon />}>
            Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.
          </Instruction>
          <Instruction icon={<InstallIcon />}>
            Tap <strong>Install</strong>, then open <strong>Radia</strong> from your Home Screen.
          </Instruction>
        </Instructions>
      )}
      <Actions onNotNow={onNotNow}>
        <StatusNote>{note}</StatusNote>
        {offer ? (
          <PrimaryButton onClick={() => void install()} disabled={phase === "installing"}>
            <InstallIcon />
            {phase === "installing" ? "One moment…" : "Install Radia"}
          </PrimaryButton>
        ) : (
          <SecondaryButton onClick={onAdded}>I’ve added it</SecondaryButton>
        )}
      </Actions>
    </>
  );
}

function menuStep(browser: AndroidBrowser) {
  switch (browser) {
    case "samsung":
      return (
        <>
          Tap <strong>☰</strong> at the bottom right.
        </>
      );
    case "chrome":
    case "edge":
      return (
        <>
          Tap <strong>⋮</strong> at the top right of the browser.
        </>
      );
    case "firefox":
      return (
        <>
          Tap <strong>⋮</strong> in the browser’s toolbar.
        </>
      );
    default:
      return <>Open your browser’s menu.</>;
  }
}
