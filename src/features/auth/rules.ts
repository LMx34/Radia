// Sign-up rules shared by the forms (in the browser) and the server.
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_DISPLAY_NAME_LENGTH = 30;

// Labels accounts made by Radia's own sign-up (in app_metadata, which only
// the server can set). The database's "before user created" hook allows
// these and Google accounts, though Supabase doesn't run the hook for
// accounts made with the secret key anyway.
export const SERVER_SIGN_UP_MARK = { created_by: "radia-server" } as const;

// A new Google account still has to confirm its name on /welcome: it has no
// email login, and hasn't confirmed its name yet. (An email account linked
// to Google keeps the name it signed up with.) `appMetadata` is the login's
// app_metadata, which only the server can change.
export function needsNameConfirmation(
  appMetadata: Record<string, unknown> | null | undefined,
): boolean {
  const providers = appMetadata?.providers;
  const hasEmailLogin = Array.isArray(providers) && providers.includes("email");
  return !hasEmailLogin && appMetadata?.name_confirmed !== true;
}

// The name a new Google account starts with: Google's full name, else its
// name, tidied and cut to the name limit (an emoji counts as one), or "".
export function googleName(userMetadata: Record<string, unknown> | null | undefined): string {
  for (const key of ["full_name", "name"]) {
    const value = userMetadata?.[key];
    if (typeof value !== "string") continue;
    const tidied = value.replace(/\s+/g, " ").trim();
    if (tidied) return [...tidied].slice(0, MAX_DISPLAY_NAME_LENGTH).join("").trim();
  }
  return "";
}

// What people are told when the name they chose is already someone else's.
// Names are unique ignoring case, which the database enforces (a clash is
// Postgres error 23505).
export const NAME_TAKEN_MESSAGE = "That name’s already taken. Please choose another.";
export const DUPLICATE_ERROR_CODE = "23505";

// A new Google account's invite code, kept for a day after /auth/callback in
// case they leave /welcome and come back without the ?invite= in its address.
// It's cleared once they confirm or cancel, and when a new Google account
// arrives without an invite, so it never carries over to someone else.
export const PENDING_INVITE_COOKIE = "radia-pending-invite";
export const PENDING_INVITE_COOKIE_PATH = "/welcome";

// Whether an account may reset a forgotten password: it has an email login
// and hasn't been linked to Google (which removed its password, so it logs in
// only with Google). The database's password_reset_allowed applies the same
// rule to an email address.
export function canResetPassword(
  appMetadata: Record<string, unknown> | null | undefined,
): boolean {
  const providers = appMetadata?.providers;
  const hasEmailLogin = Array.isArray(providers) && providers.includes("email");
  return hasEmailLogin && appMetadata?.google_linked !== true;
}

// What /forgot-password always says, whether or not an email was sent, so it
// never tells anyone who has an account.
export const PASSWORD_RESET_SENT_MESSAGE =
  "If there’s a Radia account with that email, we’ve sent it a link to reset your password. The link works for an hour.";

// What /reset-password says when its link has lost its token_hash.
export const RESET_LINK_INCOMPLETE_MESSAGE = "This reset link isn’t complete. Please ask for a new one.";
