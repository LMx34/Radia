"use client";

import { useState } from "react";
import { BUTTON } from "./buttons";

// Copies a plan ready to paste into Claude Code.
export function CopyButton({ plan }: { plan: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`/feature ${plan}`);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={copy} className={BUTTON}>
        Copy for /feature
      </button>
      <span role="status" className="text-xs text-admin-text-2">
        {copied === null ? "" : copied ? "Copied ✓" : "That couldn’t be copied. Select the text instead."}
      </span>
    </div>
  );
}
