"use client";

import { useActionState } from "react";
import { updateDisplayName, type NameFormState } from "@/features/settings/actions";
import { Field, FormError, SubmitButton } from "@/components/form-parts";
import { MAX_DISPLAY_NAME_LENGTH } from "@/features/auth/rules";
import { typedLimit } from "@/lib/text-length";

// The "Your name" form in Settings.
export function NameForm({ currentName }: { currentName: string }) {
  const [state, formAction, pending] = useActionState<NameFormState, FormData>(
    updateDisplayName,
    {},
  );

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <Field
        label="Your name"
        name="displayName"
        defaultValue={state.values?.displayName ?? currentName}
        maxLength={typedLimit(MAX_DISPLAY_NAME_LENGTH)}
        autoComplete="nickname"
        required
        hint="This is how your friends see you."
      />
      {state.saved && !pending ? (
        <p role="status" className="min-h-5 text-sm font-medium text-emerald-300">
          Saved.
        </p>
      ) : (
        <FormError message={state.error} />
      )}
      <SubmitButton pending={pending}>Save</SubmitButton>
    </form>
  );
}
