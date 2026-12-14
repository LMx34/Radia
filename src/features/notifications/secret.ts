import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

// Whether a request's Authorization header is exactly `expected`, compared
// in constant time, so a password can't be guessed bit by bit. For the
// addresses called from outside the app with a password instead of a login.
export function samePassword(given: string | null, expected: string): boolean {
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return given !== null && timingSafeEqual(digest(given), digest(expected));
}
