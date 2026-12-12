// The player's mute switch, remembered on this device. Only the Midweek Mix's
// previews are affected.
export const MUTE_KEY = "radia:mix-muted";

// Muted only when "1" was stored. A missing or broken storage means not muted.
export function readMuted(storage: Pick<Storage, "getItem"> | null): boolean {
  try {
    return storage?.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeMuted(storage: Pick<Storage, "setItem" | "removeItem"> | null, muted: boolean): void {
  try {
    if (muted) storage?.setItem(MUTE_KEY, "1");
    else storage?.removeItem(MUTE_KEY);
  } catch {
    // Storage is full or off: the switch just won't be remembered.
  }
}
