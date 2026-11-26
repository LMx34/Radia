"use client";

import { useActionState } from "react";
import { signUp, type AuthFormState } from "@/app/auth-actions";
import {
  MAX_DISPLAY_NAME_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "@/lib/auth-rules";
import { Field, FormError, SubmitButton } from "@/components/form-parts";
import { PasswordField } from "@/components/password-field";

const initialState: AuthFormState = {};

export function SignupForm() {
  const [state, formAction, pending] = useActionState(signUp, initialState);
  const values = state.values ?? {};

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <Field
        label="Your name"
        name="displayName"
        autoComplete="nickname"
        maxLength={MAX_DISPLAY_NAME_LENGTH}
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
      <Field
        label="Invite code"
        name="inviteCode"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
        hint="Ask the group for this."
        defaultValue={values.inviteCode}
      />
      <FormError message={state.error} />
      <SubmitButton pending={pending}>Create account</SubmitButton>
    </form>
  );
}
