// The first-run setup's memory, kept on this device only (never in the
// database, so each phone or computer is set up on its own):
//   - whether Radia has been added to this device's Home Screen, for
//     browsers that can't tell by themselves (Safari can't);
//   - "Not now" (or "Maybe later"), which hides the setup until Radia is
//     next opened.
// Browsers can refuse storage (private windows), so every read and write is
// wrapped: the worst that can happen is seeing the setup again.
//
// Also: Android's offer to install Radia, which can arrive before the page is
// ready, so a tiny script in the root layout catches it early.

const ADDED_KEY = "radia:setup:home-screen";
export const SNOOZE_KEY = "radia:setup:snoozed";
// "Not now" lasts until Radia is next opened (the browser's session ends), or
// at most this long, for phones and tabs that keep it open. The notifications
// step's "Maybe later" is shorter: about once a visit.
const HOUR_MS = 60 * 60 * 1000;
const SNOOZE_MS = { "home-screen": 12 * HOUR_MS, notifications: HOUR_MS } as const;

// Whether Radia is running as an app from the Home Screen (or an installed
// app on a computer), rather than in a browser tab.
export function isRunningAsApp(): boolean {
  try {
    if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
    return ["standalone", "fullscreen", "minimal-ui"].some(
      (mode) => window.matchMedia(`(display-mode: ${mode})`).matches,
    );
  } catch {
    return false;
  }
}

export function homeScreenAdded(): boolean {
  try {
    return localStorage.getItem(ADDED_KEY) === "added";
  } catch {
    return false;
  }
}

export function markHomeScreenAdded() {
  try {
    localStorage.setItem(ADDED_KEY, "added");
  } catch {
    // Not kept; they'll see the setup again next time.
  }
  noteJustAdded();
}

// Whether `step` was put off recently. A device only ever needs one of the
// steps, so they share the one time.
export function snoozedNow(now: number, step: keyof typeof SNOOZE_MS): boolean {
  try {
    const at = Number(sessionStorage.getItem(SNOOZE_KEY));
    return at > 0 && now - at < SNOOZE_MS[step];
  } catch {
    return false;
  }
}

export function snooze() {
  try {
    sessionStorage.setItem(SNOOZE_KEY, String(Date.now()));
  } catch {
    // Not kept; closing still works for now.
  }
}

// Once Radia has just been added to the Home Screen, the rest of onboarding
// waits for them to open it there, so nothing more shows in this browser on
// this visit. (Kept apart from the app itself, which may share this storage.)
const JUST_ADDED_KEY = "radia:setup:just-added";

function noteJustAdded() {
  try {
    sessionStorage.setItem(JUST_ADDED_KEY, "1");
  } catch {
    // Not kept; onboarding may carry on here instead.
  }
}

export function justAdded(): boolean {
  try {
    return !isRunningAsApp() && sessionStorage.getItem(JUST_ADDED_KEY) === "1";
  } catch {
    return false;
  }
}

// The account whose onboarding is known to be over, so this device doesn't
// ask the server again each time Home opens.
const ONBOARDED_KEY = "radia:onboarded";

export function noteOnboarded(accountId: string) {
  try {
    localStorage.setItem(ONBOARDED_KEY, accountId);
  } catch {
    // Not kept; it's asked again next time.
  }
}

export function isOnboarded(accountId: string): boolean {
  try {
    return localStorage.getItem(ONBOARDED_KEY) === accountId;
  } catch {
    return false;
  }
}

// Settings opens Home with ?setup=1 ("Show the setup again") or
// ?walkthrough=1 ("Show the walkthrough").
export const showAgainRequested = () => requested("setup");
export const walkthroughRequested = () => requested("walkthrough");

function requested(name: "setup" | "walkthrough"): boolean {
  try {
    return new URL(window.location.href).searchParams.get(name) === "1";
  } catch {
    return false;
  }
}

// Afterwards the address is tidied, so a refresh doesn't show it again.
export function forgetShowAgain() {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("setup") && !url.searchParams.has("walkthrough")) return;
    url.searchParams.delete("setup");
    url.searchParams.delete("walkthrough");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  } catch {
    // The address keeps it; harmless.
  }
}

// Android's offer to install Radia (Chrome's "beforeinstallprompt"): kept
// here once it arrives, until it's used.
export type InstallOffer = Event & {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

declare global {
  interface Window {
    __radiaInstallOffer?: InstallOffer | null;
  }
}

const OFFER_EVENT = "radia:install-offer";

export function currentInstallOffer(): InstallOffer | null {
  return typeof window === "undefined" ? null : (window.__radiaInstallOffer ?? null);
}

export function onInstallOfferChange(callback: () => void): () => void {
  window.addEventListener(OFFER_EVENT, callback);
  return () => window.removeEventListener(OFFER_EVENT, callback);
}

// Once the offer has been shown, Chrome won't show it again on this page.
export function forgetInstallOffer() {
  window.__radiaInstallOffer = null;
  window.dispatchEvent(new Event(OFFER_EVENT));
}

// Runs before anything else on every page (see src/app/layout.tsx). It keeps
// Chrome's install offer for the setup's "Install Radia" button, instead of
// Chrome's own pop-up, and remembers when Radia has been installed.
export const INSTALL_OFFER_SCRIPT = `(function () {
  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    window.__radiaInstallOffer = event;
    window.dispatchEvent(new Event(${JSON.stringify(OFFER_EVENT)}));
  });
  window.addEventListener("appinstalled", function () {
    window.__radiaInstallOffer = null;
    try { localStorage.setItem(${JSON.stringify(ADDED_KEY)}, "added"); } catch (error) {}
    try { sessionStorage.setItem(${JSON.stringify(JUST_ADDED_KEY)}, "1"); } catch (error) {}
    window.dispatchEvent(new Event(${JSON.stringify(OFFER_EVENT)}));
  });
})();`;
