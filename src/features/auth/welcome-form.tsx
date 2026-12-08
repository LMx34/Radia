"use client";

import { useActionState } from "react";
import { confirmName, type AuthFormState } from "@/features/auth/actions";
import { MAX_DISPLAY_NAME_LENGTH } from "@/features/auth/rules";
import { typedLimit } from "@/lib/text-length";
import { Field, FormError, SubmitButton } from "@/components/form-parts";

const initialState: AuthFormState = {};

// /welcome's form: the name a new Google account will go by, filled in with
// the one it has now.
export function WelcomeForm({ currentName }: { currentName: string }) {
  const [state, formAction, pending] = useActionState(confirmName, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <Field
        label="Your name"
        name="displayName"
        autoComplete="nickname"
        maxLength={typedLimit(MAX_DISPLAY_NAME_LENGTH)}
        required
        defaultValue={state.values?.displayName ?? currentName}
        key={currentName}
      />
      <FormError message={state.error} />
      <SubmitButton pending={pending}>Continue</SubmitButton>
    </form>
  );
}
