"use server";

import { timingSafeEqual } from "node:crypto";
import { redirect } from "next/navigation";
import {
  MAX_DISPLAY_NAME_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "@/lib/auth-rules";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// What a form gets back when something's wrong: a message, plus what the
// person typed (never the password), so the form can keep it.
export type AuthFormState = {
  error?: string;
  values?: Record<string, string>;
};

export async function signUp(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const displayName = field(formData, "displayName").replace(/\s+/g, " ");
  const email = field(formData, "email").toLowerCase();
  const password = String(formData.get("password") ?? "");
  const inviteCode = field(formData, "inviteCode");
  const values = { displayName, email, inviteCode };

  if (!displayName) {
    return { error: "Please enter your name.", values };
  }
  if (displayName.length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      error: `Please keep your name to ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`,
      values,
    };
  }
  if (!email.includes("@")) {
    return { error: "Please enter a valid email address.", values };
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      error: `Your password needs at least ${MIN_PASSWORD_LENGTH} characters.`,
      values,
    };
  }

  const expectedCode = process.env.INVITE_CODE?.trim();
  if (!expectedCode) {
    return { error: "Sign-up isn’t open yet.", values };
  }
  if (!sameCode(inviteCode, expectedCode)) {
    return {
      error: "That invite code isn’t right. Check it with the group.",
      values,
    };
  }

  // Public sign-up is switched off in Supabase, so accounts can only be
  // created here, after the invite code has been checked. The account is
  // created already confirmed, so no confirmation email is sent.
  const { error: createError } = await createAdminClient().auth.admin.createUser(
    {
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: displayName },
    },
  );
  if (createError) {
    if (createError.code === "email_exists") {
      return {
        error: "There’s already an account with that email. Try logging in instead.",
        values,
      };
    }
    if (createError.code === "weak_password") {
      return { error: "Please choose a stronger password.", values };
    }
    if (createError.code === "email_address_invalid") {
      return { error: "Please enter a valid email address.", values };
    }
    console.error("Sign-up failed:", createError.code, createError.message);
    return {
      error: "Something went wrong creating your account. Please try again.",
      values,
    };
  }

  const supabase = await createClient();
  const { error: logInError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (logInError) {
    console.error("Log-in after sign-up failed:", logInError.message);
    redirect("/login");
  }
  redirect("/");
}

export async function logIn(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = field(formData, "email").toLowerCase();
  const password = String(formData.get("password") ?? "");
  const values = { email };

  if (!email || !password) {
    return { error: "Please enter your email and password.", values };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === "invalid_credentials") {
      return {
        error: "That email and password don’t match. Please try again.",
        values,
      };
    }
    console.error("Log-in failed:", error.code, error.message);
    return { error: "Something went wrong. Please try again.", values };
  }
  redirect("/");
}

export async function logOut() {
  const supabase = await createClient();
  // "local" logs out this device only, not the person's other devices.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}

function field(formData: FormData, name: string) {
  return String(formData.get(name) ?? "").trim();
}

// Compares invite codes, ignoring capital letters and spaces at either end.
// timingSafeEqual stops anyone working the code out from response times.
function sameCode(attempt: string, expected: string) {
  const a = Buffer.from(attempt.trim().toLowerCase());
  const b = Buffer.from(expected.trim().toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}
