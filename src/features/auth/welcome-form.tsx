"use client";

import { useActionState, useState } from "react";
import { cancelSignUp, confirmName, type AuthFormState } from "@/features/auth/actions";
import { MAX_DISPLAY_NAME_LENGTH } from "@/features/auth/rules";
import { typedLimit } from "@/lib/text-length";
import { Field, FormError, SubmitButton } from "@/components/form-parts";
import { ConfirmSheet } from "@/components/confirm-sheet";

const initialState: AuthFormState = {};

// /welcome's form: the name a new Google account will go by, filled in with
// the one it has now, plus the invite code it arrived with (if any). "Cancel"
// deletes the half-made account instead, after an "Are you sure?".
export function WelcomeForm({ currentName, invite }: { currentName: string; invite: string }) {
  const [state, formAction, pending] = useActionState(confirmName, initialState);
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  return (
    <>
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
        {invite && <input type="hidden" name="code" value={invite} />}
        <FormError message={state.error} />
        <SubmitButton pending={pending}>Continue</SubmitButton>
      </form>
      <button
        type="button"
        onClick={() => setConfirmingCancel(true)}
        disabled={pending}
        className="mt-3 min-h-11 w-full rounded-full text-sm font-medium text-text-muted transition hover:text-text disabled:opacity-60"
      >
        Cancel
      </button>
      {confirmingCancel && (
        <ConfirmSheet
          title="Cancel signing up?"
          message="Your Radia account will be deleted. You can sign up again any time."
          confirmLabel="Cancel sign-up"
          dismissLabel="Keep going"
          onConfirm={() => cancelSignUp()}
          onClose={() => setConfirmingCancel(false)}
        />
      )}
    </>
  );
}
