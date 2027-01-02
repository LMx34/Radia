"use client";

import { useState, useTransition } from "react";
import { syncNow } from "./actions";

export function SyncButton() {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const sync = () =>
    startTransition(async () => {
      setError(null);
      const result = await syncNow().catch(() => null);
      const problem = result ? result.error : "That sync didn’t work. Please try again.";
      startTransition(() => setError(problem ?? null));
    });

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={sync}
        disabled={pending}
        className="min-h-10 rounded-md border border-admin-border bg-admin-raised px-4 text-sm font-semibold transition hover:border-admin-axis focus-visible:outline-2 focus-visible:outline-admin-accent disabled:opacity-60"
      >
        {pending ? "Syncing…" : "Sync now"}
      </button>
      {error && <p role="alert" className="text-xs text-admin-down">{error}</p>}
    </div>
  );
}
