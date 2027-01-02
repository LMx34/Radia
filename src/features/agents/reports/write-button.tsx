"use client";

import { useState, useTransition } from "react";
import { writeReportNow } from "../actions";
import { BUTTON } from "../buttons";

// "Write it now", or "Try again" when it failed.
export function WriteButton({ again }: { again: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const write = () =>
    startTransition(async () => {
      setError(null);
      const result = await writeReportNow().catch(() => null);
      const problem = result ? result.error : "That didn’t work. Please try again.";
      startTransition(() => setError(problem ?? null));
    });

  return (
    <div className="flex flex-col items-start gap-1">
      <button type="button" onClick={write} disabled={pending} className={BUTTON}>
        {pending ? "Starting…" : again ? "Try again" : "Write it now"}
      </button>
      {error && <p role="alert" className="text-xs text-admin-down">{error}</p>}
    </div>
  );
}
