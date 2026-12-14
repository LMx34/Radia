"use client";

import { useActionState } from "react";
import Link from "next/link";
import { setNewPassword, type AuthFormState } from "@/features/auth/actions";
import { FormError, SubmitButton } from "@/components/form-parts";
import { PasswordField } from "@/features/auth/password-field";
import { MIN_PASSWORD_LENGTH } from "@/features/auth/rules";

const initialState: AuthFormState = {};

// /reset-password's form: a new password, sent with the email link's
// token_hash. On success setNewPassword goes Home.
export function ResetPasswordForm({ tokenHash }: { tokenHash: string }) {
  const [state, formAction, pending] = useActionState(setNewPassword, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="token_hash" value={tokenHash} />
      <PasswordField
        label="New password"
        name="password"
        autoComplete="new-password"
        minLength={MIN_PASSWORD_LENGTH}
        hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        required
      />
      <FormError message={state.error} />
      {state.error && (
        <Link
          href="/forgot-password"
          className="-mt-2 inline-flex min-h-11 items-center self-start text-sm font-medium text-lilac underline-offset-4 hover:underline"
        >
          Ask for a new link
        </Link>
      )}
      <SubmitButton pending={pending}>Save new password</SubmitButton>
    </form>
  );
}
