"use server";

import { redirect } from "next/navigation";
import {
  MAX_DISPLAY_NAME_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "@/lib/auth-rules";
import { cleanCode, isCode, isInvitePath } from "@/lib/codes";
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
  const typedCode = field(formData, "code");
  const code = cleanCode(typedCode);
  const values = { displayName, email, code: typedCode };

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

  if (!isCode(code)) {
    return {
      error: "Please enter the code a friend or group gave you. It has 8 letters and numbers, like K7MP-3QXR.",
      values,
    };
  }

  // The code must belong to a person or a group. Public sign-up is switched
  // off in Supabase, so accounts can only be created here, after this check.
  const admin = createAdminClient();
  const { data: matches, error: checkError } = await admin.rpc("check_code", { p_code: code });
  if (checkError) {
    console.error("Checking a sign-up code failed:", checkError.code, checkError.message);
    return { error: "Something went wrong. Please try again.", values };
  }
  if (!matches?.length) {
    return {
      error: "That code doesn’t match a friend or a group. Check it and try again.",
      values,
    };
  }

  // The account is created already confirmed, so no confirmation email is
  // sent. The database gives it a personal code and, while the owner switch
  // is on, makes it the owner's friend.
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

  // Connect the new account using the code: friends with the code's owner,
  // or a member of the group.
  const { data: connected, error: connectError } = await admin.rpc("connect_new_account", {
    p_user_id: created.user.id,
    p_code: code,
  });
  if (connectError || !connected?.length) {
    // Only happens if the code was replaced a moment ago. Undo the account,
    // so they can try again with the new code.
    if (connectError) console.error("Connecting a new account failed:", connectError.code, connectError.message);
    await admin.auth.admin.deleteUser(created.user.id);
    return {
      error: "That code has just stopped working. Ask for the new one and try again.",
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
