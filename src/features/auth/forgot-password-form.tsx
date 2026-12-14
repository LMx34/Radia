"use client";

import { useActionState } from "react";
import { requestPasswordReset, type AuthFormState } from "@/features/auth/actions";
import { Field, FormError, SubmitButton } from "@/components/form-parts";

const initialState: AuthFormState = {};

// /forgot-password's form: one email address. Once it's sent, the form gives
// way to the same answer whatever happened (see requestPasswordReset).
export function ForgotPasswordForm() {
  const [state, formAction, pending] = useActionState(requestPasswordReset, initialState);

  if (state.message) {
    return (
      <p role="status" className="rounded-2xl bg-lilac/10 px-4 py-3 text-balance text-text-2">
        {state.message}
      </p>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        required
        defaultValue={state.values?.email}
      />
      <FormError message={state.error} />
      <SubmitButton pending={pending}>Send reset link</SubmitButton>
    </form>
  );
}
