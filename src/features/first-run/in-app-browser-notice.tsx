"use client";

import { useState, useSyncExternalStore } from "react";
import { CopyIcon } from "@/features/first-run/art";
import { inAppBrowserOf, platformOf, type Platform } from "@/features/first-run/device";
import { isRunningAsApp } from "@/features/first-run/memory";

export type InAppBrowser = { name: string; platform: Platform };

const noChanges = () => () => {};

// Snapshots must be simple values, so the answer is kept as "platform|name".
function inAppSnapshot(): string {
  try {
    if (isRunningAsApp()) return "";
    const touch = navigator.maxTouchPoints ?? 0;
    const name = inAppBrowserOf(navigator.userAgent, touch);
    return name ? `${platformOf(navigator.userAgent, touch)}|${name}` : "";
  } catch {
    return "";
  }
}

// Whether Radia is open in an app's built-in browser (Instagram's, say), and
// which. Null on the server and in proper browsers.
export function useInAppBrowser(): InAppBrowser | null {
  const snapshot = useSyncExternalStore(noChanges, inAppSnapshot, () => "");
  if (!snapshot) return null;
  const [platform, name] = snapshot.split("|");
  return { platform: platform as Platform, name };
}

// The browser to open Radia in instead.
export function properBrowserName(platform: Platform): string {
  if (platform === "iphone") return "Safari";
  if (platform === "android") return "Chrome";
  return "your browser";
}

// "Instagram’s browser", or "an app’s built-in browser".
export function describeInAppBrowser(name: string): string {
  return name === "an app" ? "an app’s built-in browser" : `${name}’s browser`;
}

// Shown on log-in, sign-up and invite pages when they're open in an app's
// built-in browser, which can't add Radia to the Home Screen or show
// notifications.
export function InAppBrowserNotice() {
  const app = useInAppBrowser();
  if (!app) return null;
  const browser = properBrowserName(app.platform);
  return (
    <section
      aria-labelledby="in-app-browser-heading"
      data-in-app-browser={app.name}
      className="mb-5 rounded-[18px] border border-rose-tint-line bg-surface p-5 shadow-xl shadow-black/30"
    >
      <h2 id="in-app-browser-heading" className="text-lg font-semibold text-balance">
        Open this in {browser}
      </h2>
      <p className="mt-1 text-sm text-balance text-text-2">
        You’re in {describeInAppBrowser(app.name)}, which can’t add Radia to your Home Screen or send you
        notifications.
      </p>
      <p className="mt-2 text-sm text-balance text-text-muted">
        <OpenInBrowserHint platform={app.platform} /> Or copy the link and paste it into {browser}.
      </p>
      <CopyLinkButton className="mt-4" />
    </section>
  );
}

export function OpenInBrowserHint({ platform }: { platform: Platform }) {
  const browser = properBrowserName(platform);
  if (platform === "android") {
    return (
      <>
        Tap ⋮ or the app’s menu, then “Open in {browser}” (it may say “Open in browser”).
      </>
    );
  }
  return (
    <>
      Tap ⋯ or the app’s menu, then “Open in {browser}” (it may say “Open in browser”).
    </>
  );
}

// Copies the page's address. If the app's browser won't allow copying, the
// address is shown instead, to copy by hand.
export function CopyLinkButton({ className = "", primary = false }: { className?: string; primary?: boolean }) {
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no");
  const [link, setLink] = useState("");

  async function copy(button: HTMLButtonElement) {
    const url = window.location.href;
    setLink(url);
    setCopied((await copyText(url, button)) ? "yes" : "failed");
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={(event) => void copy(event.currentTarget)}
        data-copy-link
        className={`flex w-full items-center justify-center gap-2 rounded-full py-3 font-semibold transition ${
          primary
            ? "bg-lilac text-on-lilac hover:bg-lilac-hover"
            : "border border-line-strong text-lilac hover:bg-lilac/10"
        }`}
      >
        <CopyIcon />
        <span aria-live="polite">{copied === "yes" ? "Link copied" : "Copy link"}</span>
      </button>
      {copied === "failed" && (
        <p className="mt-3 text-sm text-text-muted">
          Couldn’t copy it here. Press and hold this link to copy it:{" "}
          <span className="font-medium break-all text-text-2 select-all">{link}</span>
        </p>
      )}
    </div>
  );
}

async function copyText(text: string, from: HTMLElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older or stricter browsers: copy from a hidden text box instead. It goes
    // next to the button, so it still works inside the setup's window.
    try {
      const box = document.createElement("textarea");
      box.value = text;
      box.setAttribute("readonly", "");
      box.style.position = "fixed";
      box.style.opacity = "0";
      (from.parentElement ?? document.body).appendChild(box);
      box.select();
      const copied = document.execCommand("copy");
      box.remove();
      return copied;
    } catch {
      return false;
    }
  }
}
