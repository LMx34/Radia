"use client";

import { useActionState } from "react";
import { signUp, type AuthFormState } from "@/features/auth/actions";
import {
  MAX_DISPLAY_NAME_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "@/features/auth/rules";
import { typedLimit } from "@/lib/text-length";
import { Field, FormError, SubmitButton } from "@/components/form-parts";
import { PasswordField } from "@/features/auth/password-field";

const initialState: AuthFormState = {};

// The sign-up form: a name, email and password. `inviteCode` is the code of
// the friend's or group's invite link the person arrived through, if any. It
// goes along with the form, so they're connected once they've signed up.
export function SignupForm({ inviteCode }: { inviteCode?: string }) {
  const [state, formAction, pending] = useActionState(signUp, initialState);
  const values = state.values ?? {};

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {inviteCode && <input type="hidden" name="code" value={inviteCode} />}
      <Field
        label="Your name"
        name="displayName"
        autoComplete="nickname"
        maxLength={typedLimit(MAX_DISPLAY_NAME_LENGTH)}
        required
        hint="This is how your friends will see you."
        defaultValue={values.displayName}
      />
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        required
        defaultValue={values.email}
      />
      <PasswordField
        label="Password"
        name="password"
        autoComplete="new-password"
        minLength={MIN_PASSWORD_LENGTH}
        required
        hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
      />
      <FormError message={state.error} />
      <SubmitButton pending={pending}>Create account</SubmitButton>
    </form>
  );
}
