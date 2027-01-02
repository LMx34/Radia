"use client";

import { useState, type ReactNode } from "react";
import { BottomSheet } from "@/components/bottom-sheet";

// A compact row, such as "Your code  K7MP-3QXR  ›", that opens the code with
// its QR code and "Share link" in a slide-up sheet, so the page stays short
// and the things you use most come first.
export function CodeSheetButton({
  label,
  code,
  shownCode,
  title,
  children,
}: {
  label: string; // e.g. "Your code"
  code: string; // the code itself
  shownCode: string; // as people read it, e.g. "K7MP-3QXR"
  title: string; // the sheet's title
  children: ReactNode; // what the sheet shows (the code card)
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <CodeRow label={label} code={code} shownCode={shownCode} onOpen={() => setOpen(true)} />
      {open && (
        <BottomSheet title={title} onClose={() => setOpen(false)}>
          {children}
        </BottomSheet>
      )}
    </>
  );
}

// The row itself.
export function CodeRow({
  label,
  code,
  shownCode,
  onOpen,
}: {
  label: string;
  code: string;
  shownCode: string;
  onOpen: () => void;
}) {
  return (
    <button
        type="button"
        data-code-button
        onClick={onOpen}
        className="flex w-full items-center gap-3 rounded-[18px] border border-line bg-gradient-to-br from-avatar to-surface p-3.5 text-left transition hover:border-line-strong active:scale-[0.99]"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-lilac-tint text-lilac-tint-text">
          <QrIcon />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{label}</span>
          <span className="block font-mono text-base tracking-[2px] text-text-2" data-code={code}>
            {shownCode}
          </span>
        </span>
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="size-5 shrink-0 text-text-muted"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M9 6l6 6-6 6" />
        </svg>
    </button>
  );
}

function QrIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2" />
    </svg>
  );
}
