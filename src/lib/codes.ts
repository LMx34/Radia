// Personal codes and group invite codes: 8 capital letters and digits,
// leaving out the ones that are easy to mix up (0/O and 1/I/L). People may
// type them in lower case, with spaces or a dash, so they're tidied first.
// (The database makes the codes and has the same rules.)
const CODE = /^[A-HJKMNP-Z2-9]{8}$/;

export function cleanCode(typed: string): string {
  return typed.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isCode(code: string): boolean {
  return CODE.test(code);
}

// Shown in two halves, so it's easier to read out: K7MP-3QXR.
export function formatCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export type CodeKind = "person" | "group";

// Where a QR code or invite link points: /add/CODE for a person, /join/CODE
// for a group.
export function codePath(kind: CodeKind, code: string): string {
  return `/${kind === "group" ? "join" : "add"}/${code}`;
}

// An invite link's path, e.g. "/add/K7MP3QXR". Used to send people back to
// it after logging in, so only these exact shapes are allowed.
const INVITE_PATH = /^\/(?:add|join)\/[A-Za-z0-9-]{1,20}$/;

export function isInvitePath(path: string): boolean {
  return INVITE_PATH.test(path);
}
