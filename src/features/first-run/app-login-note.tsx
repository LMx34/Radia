"use client";

import { useSyncExternalStore } from "react";
import { isRunningAsApp } from "@/features/first-run/memory";

const noChanges = () => () => {};

// On the log-in page in the Home Screen app, which keeps its own login
// (separate from Safari's): a welcome, so logging in again makes sense.
export function AppLoginNote() {
  const app = useSyncExternalStore(noChanges, isRunningAsApp, () => false);
  if (!app) return null;
  return (
    <p data-app-login-note className="mb-5 rounded-2xl bg-lilac/10 px-4 py-3 text-balance text-lilac-soft">
      Welcome to the Radia app! Log in once more to finish setting up.
    </p>
  );
}
