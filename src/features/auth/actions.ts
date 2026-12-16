"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/features/auth/current-user";
import {
  DUPLICATE_ERROR_CODE,
  MAX_DISPLAY_NAME_LENGTH,
  MIN_PASSWORD_LENGTH,
  NAME_TAKEN_MESSAGE,
  PENDING_INVITE_COOKIE,
  PASSWORD_RESET_SENT_MESSAGE,
  PENDING_INVITE_COOKIE_PATH,
  RESET_LINK_INCOMPLETE_MESSAGE,
  SERVER_SIGN_UP_MARK,
  canResetPassword,
  needsNameConfirmation,
} from "@/features/auth/rules";
import { characterCount } from "@/lib/text-length";
import { cleanCode, isCode, isInvitePath } from "@/features/codes/codes";
import { spotifyOAuthSettings } from "@/features/spotify/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// What a form gets back when something's wrong: a message, plus what the
// person typed (never the password), so the form can keep it.
export type AuthFormState = {
  error?: string;
  values?: Record<string, string>;
  // A message that isn't an error, such as /forgot-password's answer.
  message?: string;
};

// Where a new account goes once it's set up: the optional "Connect Spotify"
// step while that feature is switched on, otherwise Home.
function afterSignUp(): string {
  return spotifyOAuthSettings() ? "/connect-spotify" : "/";
}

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
  // makes it the owner's friend. Supabase's sign-up is switched on for
  // Google, and the database's "before user created" hook refuses every
  // other sign-up through the public key. (The hook doesn't run for accounts
  // made with the secret key, like this one. The mark in app_metadata just
  // labels it as Radia's own, and the hook would let it through if it did.)
  const admin = createAdminClient();
  // Names are unique (ignoring case), so check before making the account.
  // The database enforces it too, which catches a name taken in between.
  if (await nameTaken(displayName)) {
    return { error: NAME_TAKEN_MESSAGE, values };
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: displayName },
    app_metadata: { ...SERVER_SIGN_UP_MARK },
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
    // Supabase reports the database refusing the new profile only as a
    // general database error, so ask again whether the name was taken.
    if (await nameTaken(displayName)) {
      return { error: NAME_TAKEN_MESSAGE, values };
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
  redirect(afterSignUp());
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

// Whether a confirmed account already has this name, ignoring case. If the
// check itself fails it says no, and the database still refuses a clash.
async function nameTaken(displayName: string): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("display_name_taken", {
    p_name: displayName,
  });
  if (error) {
    console.error("Checking whether a name is taken failed:", error.code, error.message);
    return false;
  }
  return data === true;
}


// "Continue with Google", on the log-in and sign-up pages. Supabase sends
// the browser to Google, then back to /auth/callback, carrying the invite
// they arrived with: `code` from sign-up (to connect a new account) or
// `next` from log-in (an invite link to go back to). Anything else is
// dropped.
export async function continueWithGoogle(formData: FormData): Promise<void> {
  const back = new URL("/auth/callback", await siteOrigin());
  const inviteCode = cleanCode(field(formData, "code"));
  if (isCode(inviteCode)) back.searchParams.set("invite", inviteCode);
  const next = field(formData, "next");
  if (isInvitePath(next)) back.searchParams.set("next", next);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: back.toString(),
      // Lets people with several Google accounts choose which one.
      queryParams: { prompt: "select_account" },
    },
  });
  if (error || !data?.url) {
    console.error("Starting the Google login failed:", error?.code, error?.message);
    redirect("/login?error=google");
  }
  redirect(data.url);
}

// This site's own address (localhost, a preview or the live site), for
// Supabase to send people back to. Supabase only goes back to addresses on
// its allow list, so a forged header can't send anyone elsewhere.
async function siteOrigin(): Promise<string> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  if (host) {
    const protocol = requestHeaders.get("x-forwarded-proto") ?? "https";
    return `${protocol}://${host}`;
  }
  return requestHeaders.get("origin") ?? "http://localhost:3000";
}

// /welcome: a new Google account confirms the name its friends will see,
// once. Then the proxy stops sending them there.
export async function confirmName(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const displayName = String(formData.get("displayName") ?? "").replace(/\s+/g, " ").trim();
  const values = { displayName };
  if (!displayName) {
    return { error: "Please enter your name.", values };
  }
  if (characterCount(displayName) > MAX_DISPLAY_NAME_LENGTH) {
    return {
      error: `Please keep your name to ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`,
      values,
    };
  }

  // Saves the name and marks the profile confirmed, which reserves the name
  // and, the first time, makes them the owner's friend (if the switch is on).
  const supabase = await createClient();
  const { error: nameError } = await supabase.rpc("confirm_my_name", { p_name: displayName });
  if (nameError) {
    if (nameError.code === DUPLICATE_ERROR_CODE) {
      return { error: NAME_TAKEN_MESSAGE, values };
    }
    console.error("Confirming a name failed:", nameError.code, nameError.message);
    return { error: "We couldn’t save your name. Please try again.", values };
  }

  // Only the server can change app_metadata. Refreshing the login puts the
  // change in the login cookie, which is what the proxy reads.
  const { error: markError } = await createAdminClient().auth.admin.updateUserById(user.id, {
    app_metadata: { name_confirmed: true },
  });
  if (markError) {
    console.error("Marking a name confirmed failed:", markError.code, markError.message);
    return { error: "We couldn’t save your name. Please try again.", values };
  }

  // Connected through the invite link they arrived with (carried here from
  // /auth/callback), now that they're no longer hidden. If its code was
  // replaced meanwhile, this connects nobody, and they carry on all the same.
  const inviteCode = cleanCode(field(formData, "code"));
  if (isCode(inviteCode)) {
    const { error: connectError } = await createAdminClient().rpc("connect_new_account", {
      p_user_id: user.id,
      p_code: inviteCode,
    });
    if (connectError) {
      console.error("Connecting a new Google account failed:", connectError.code, connectError.message);
    }
  }
  const { error: refreshError } = await supabase.auth.refreshSession();
  if (refreshError) {
    // Without the refresh, the proxy would send them straight back here.
    console.error("Refreshing the login after confirming a name failed:", refreshError.message);
    return { error: "We couldn’t finish setting up. Please try again.", values };
  }
  await forgetPendingInvite();
  redirect(afterSignUp());
}

// /welcome's "Cancel": deletes a new Google account that hasn't confirmed its
// name yet (its profile, code and everything else go with it), logs it out
// and goes back to the log-in page. Any other account is never deleted here:
// it just goes Home.
export async function cancelSignUp(): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // The account as the server has it now, not as the login cookie last saw it.
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.getUserById(user.id);
  if (error || !data?.user) {
    console.error("Looking up an account to cancel failed:", error?.code, error?.message);
    redirect("/welcome");
  }
  if (!needsNameConfirmation(data.user.app_metadata)) redirect("/");

  const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
  if (deleteError) {
    console.error("Cancelling a sign-up failed:", deleteError.code, deleteError.message);
    redirect("/welcome");
  }
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  await forgetPendingInvite();
  redirect("/login");
}

// Clears the invite /auth/callback kept for /welcome (see
// PENDING_INVITE_COOKIE), so it can't carry over to a later sign-up.
async function forgetPendingInvite(): Promise<void> {
  (await cookies()).set(PENDING_INVITE_COOKIE, "", {
    path: PENDING_INVITE_COOKIE_PATH,
    maxAge: 0,
  });
}

// /forgot-password: emails a link to reset the password, through Supabase's
// recovery email, but only to an account that has a password to reset (not
// a Google one). Whatever happens, it gives the same answer, so nobody can
// use it to find out who has an account. Supabase itself allows one email a
// minute per address.
export async function requestPasswordReset(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = field(formData, "email").toLowerCase();
  const values = { email };
  if (!email.includes("@")) {
    return { error: "Please enter a valid email address.", values };
  }
  const sent = { message: PASSWORD_RESET_SENT_MESSAGE };

  const { data: allowed, error: lookUpError } = await createAdminClient().rpc(
    "password_reset_allowed",
    { p_email: email },
  );
  if (lookUpError) {
    // Never log the address: only the error's code.
    console.error("Checking a password reset failed:", lookUpError.code);
    return sent;
  }
  if (allowed !== true) return sent;

  // The email's link (supabase/templates/recovery.html) goes to this site's
  // /reset-password with its own token_hash, so it works in any browser.
  const redirectTo = new URL("/reset-password", await siteOrigin()).toString();
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
  if (error && error.code !== "over_email_send_rate_limit") {
    console.error("Sending a password reset email failed:", error.code);
  }
  return sent;
}

// /reset-password's form: the link's token_hash and the new password. The
// link is only used up here, not by opening the page, so email apps that
// open links to check them don't spoil it. Afterwards they're logged in, every
// other device is logged out, and they go Home. If anything fails once the
// link has logged them in, that login ends again.
export async function setNewPassword(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const tokenHash = field(formData, "token_hash");
  const password = String(formData.get("password") ?? "");
  if (!tokenHash) return { error: RESET_LINK_INCOMPLETE_MESSAGE };
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { error: `Your password needs at least ${MIN_PASSWORD_LENGTH} characters.` };
  }

  const supabase = await createClient();
  const { data, error: verifyError } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: "recovery",
  });
  if (verifyError || !data?.user) {
    if (verifyError) console.error("Checking a reset link failed:", verifyError.code);
    return { error: "This link has expired or has already been used. Please ask for a new one." };
  }

  const endThisLogin = () => supabase.auth.signOut({ scope: "local" });

  // Linked to Google since the email was sent: it logs in only with Google.
  if (!canResetPassword(data.user.app_metadata)) {
    await endThisLogin();
    return { error: "This account logs in with Google. Please use Continue with Google." };
  }

  const { error: updateError } = await supabase.auth.updateUser({ password });
  if (updateError) {
    await endThisLogin();
    if (updateError.code === "same_password") {
      return { error: "That’s your current password. Please choose a new one." };
    }
    if (updateError.code === "weak_password") {
      return { error: "Please choose a stronger password." };
    }
    console.error("Setting a new password failed:", updateError.code);
    return { error: "Something went wrong. Please try again." };
  }

  // Anyone who knew the old password loses their login too.
  const { error: signOutError } = await supabase.auth.signOut({ scope: "others" });
  if (signOutError) {
    console.error("Logging out other devices after a reset failed:", signOutError.code);
    await endThisLogin();
    return { error: "Something went wrong. Please try again." };
  }
  redirect("/");
}
