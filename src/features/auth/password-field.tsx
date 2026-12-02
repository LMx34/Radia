"use client";

import { useState } from "react";
import { FieldHint, INPUT_CLASS, type FieldProps } from "@/components/form-parts";

// A password box with an eye button that shows or hides what's been typed.
export function PasswordField({
  label,
  hint,
  name,
  id,
  ...inputProps
}: Omit<FieldProps, "type">) {
  const [visible, setVisible] = useState(false);
  const inputId = id ?? name;
  const hintId = hint ? `${inputId}-hint` : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium text-lilac-soft">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          name={name}
          type={visible ? "text" : "password"}
          aria-describedby={hintId}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className={`${INPUT_CLASS} pr-12`}
          {...inputProps}
        />
        <button
          type="button"
          onClick={() => setVisible((shown) => !shown)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-controls={inputId}
          className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-2xl text-mist transition hover:text-lilac-soft focus-visible:text-lilac-soft focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-lilac"
        >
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
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
            <circle cx="12" cy="12" r="3" />
            {/* A line through the eye while the password is showing: tap to hide it again. */}
            {visible && <path d="M4 4l16 16" />}
          </svg>
        </button>
      </div>
      <FieldHint id={hintId} hint={hint} />
    </div>
  );
}
