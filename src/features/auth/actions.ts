"use server";

import { redirect } from "next/navigation";
import {
  MAX_DISPLAY_NAME_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "@/features/auth/rules";
import { characterCount } from "@/lib/text-length";
import { cleanCode, isCode, isInvitePath } from "@/features/codes/codes";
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
  // The code of the invite link they arrived through, if any.
  const inviteCode = cleanCode(field(formData, "code"));
  const values = { displayName, email };

  if (!displayName) {
    return { error: "Please enter your name.", values };
  }
  if (characterCount(displayName) > MAX_DISPLAY_NAME_LENGTH) {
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

  // Anyone can sign up, with one account per email address (Supabase
  // refuses a second one). Public sign-up is switched off in Supabase, so
  // accounts can only be created here, after the checks above. The account
  // is created already confirmed, so no confirmation email is sent. The
  // database gives it a personal code and, while the owner switch is on,
  // makes it the owner's friend.
  const admin = createAdminClient();
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: displayName },
  });
  if (createError || !created.user) {
    if (createError?.code === "email_exists") {
      return {
        error: "There’s already an account with that email. Try logging in instead.",
        values,
      };
    }
    if (createError?.code === "weak_password") {
      return { error: "Please choose a stronger password.", values };
    }
    if (createError?.code === "email_address_invalid") {
      return { error: "Please enter a valid email address.", values };
    }
    console.error("Sign-up failed:", createError?.code, createError?.message);
    return {
      error: "Something went wrong creating your account. Please try again.",
      values,
    };
  }

  // From an invite link: friends with the link's owner, or a member of the
  // group. If its code was replaced a moment ago, this connects nobody, but
  // they're signed up all the same and can add their friends afterwards.
  if (isCode(inviteCode)) {
    const { error: connectError } = await admin.rpc("connect_new_account", {
      p_user_id: created.user.id,
      p_code: inviteCode,
    });
    if (connectError) {
      console.error("Connecting a new account failed:", connectError.code, connectError.message);
    }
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
  // Where to go afterwards: back to an invite link, if they came from one.
  const next = field(formData, "next");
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
  redirect(isInvitePath(next) ? next : "/");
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

// Stub for /feature google-login: replaced by the implementation.
export async function continueWithGoogle(_formData: FormData): Promise<void> {
  return undefined;
}

// Stub for /feature google-login: replaced by the implementation.
export async function confirmName(
  _previous: AuthFormState,
  _formData: FormData,
): Promise<AuthFormState> {
  return {};
}
