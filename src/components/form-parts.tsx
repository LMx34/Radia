"use client";

import type { ComponentProps, ReactNode } from "react";
import { PRIMARY_BUTTON } from "@/components/buttons";
import { keepAboveKeyboard } from "@/lib/keyboard";

export type FieldProps = ComponentProps<"input"> & {
  label: string;
  name: string;
  hint?: ReactNode;
};

// The look shared by every text box.
export const INPUT_CLASS =
  "min-h-12 w-full rounded-[14px] border border-line-strong bg-surface px-4 py-2.5 text-base text-text outline-none transition placeholder:text-text-muted focus:border-focus focus:ring-2 focus:ring-lilac/20";

// A labelled text box, with an optional hint underneath. On a phone, its
// form's button stays in view above the keyboard while you type.
export function Field({ label, hint, name, id, onFocus, ...inputProps }: FieldProps) {
  const inputId = id ?? name;
  const hintId = hint ? `${inputId}-hint` : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium text-text-2">
        {label}
      </label>
      <input
        id={inputId}
        name={name}
        aria-describedby={hintId}
        className={INPUT_CLASS}
        onFocus={(event) => {
          keepAboveKeyboard(event.currentTarget.form?.querySelector<HTMLElement>("button[type=submit]") ?? null);
          onFocus?.(event);
        }}
        {...inputProps}
      />
      <FieldHint id={hintId} hint={hint} />
    </div>
  );
}

export function FieldHint({ id, hint }: { id?: string; hint?: ReactNode }) {
  if (!hint) return null;
  return (
    <p id={id} className="text-xs text-text-muted">
      {hint}
    </p>
  );
}

// Where a form's error message appears. Screen readers announce changes.
export function FormError({ message }: { message?: string }) {
  return (
    <p aria-live="polite" className="min-h-5 text-sm font-medium text-rose-tint-text">
      {message}
    </p>
  );
}

export function SubmitButton({
  pending,
  children,
}: {
  pending: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="submit"
      disabled={pending}
      className={PRIMARY_BUTTON}
    >
      {pending ? "One moment…" : children}
    </button>
  );
}
