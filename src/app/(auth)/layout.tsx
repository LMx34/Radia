import type { ReactNode } from "react";
import { InAppBrowserNotice } from "@/features/first-run/in-app-browser-notice";

// Shared look for the log-in and sign-up pages. Friends often open invite
// links from a chat app, so these pages say when they're in an app's
// built-in browser and should switch to Safari or Chrome.
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
      <header className="mb-8 text-center">
        <h1 className="font-script text-6xl text-wordmark">Radia</h1>
        <p className="mt-3 text-text-muted">One song each, revealed together every Sunday.</p>
      </header>
      <InAppBrowserNotice />
      {children}
    </main>
  );
}
