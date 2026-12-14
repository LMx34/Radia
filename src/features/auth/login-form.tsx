"use client";

import { useActionState } from "react";
import Link from "next/link";
import { logIn, type AuthFormState } from "@/features/auth/actions";
import { Field, FormError, SubmitButton } from "@/components/form-parts";
import { PasswordField } from "@/features/auth/password-field";

const initialState: AuthFormState = {};

// The log-in form. `next` is an invite link to go back to afterwards.
export function LoginForm({ next }: { next?: string }) {
  const [state, formAction, pending] = useActionState(logIn, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {next && <input type="hidden" name="next" value={next} />}
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        required
        defaultValue={state.values?.email}
      />
      <PasswordField label="Password" name="password" autoComplete="current-password" required />
      <Link
        href="/forgot-password"
        className="-mt-2 inline-flex min-h-11 items-center self-end text-sm font-medium text-lilac underline-offset-4 hover:underline"
      >
        Forgot your password?
      </Link>
      <FormError message={state.error} />
      <SubmitButton pending={pending}>Log in</SubmitButton>
    </form>
  );
}
