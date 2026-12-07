// Sign-up rules shared by the forms (in the browser) and the server.
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_DISPLAY_NAME_LENGTH = 30;

// Stub for /feature google-login: replaced by the implementation.
export function needsNameConfirmation(
  _appMetadata: Record<string, unknown> | null | undefined,
): boolean {
  return false;
}

// Stub for /feature google-login: replaced by the implementation.
export function googleName(_userMetadata: Record<string, unknown> | null | undefined): string {
  return "";
}
