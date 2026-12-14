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

// Stub for /feature password-reset: replaced by the implementation.
export function canResetPassword(
  _appMetadata: Record<string, unknown> | null | undefined,
): boolean {
  return false;
}

// Stub for /feature password-reset: replaced by the implementation.
export const PASSWORD_RESET_SENT_MESSAGE = "";
