// Stub for /feature midweek-mix-home: replaced by the implementation.
export type MixState = "open" | "closed";

// Stub for /feature midweek-mix-home: replaced by the implementation.
export function mixState(
  prompt: { opens_at: string | null; closes_at: string | null } | null,
  now: number,
): MixState {
  void prompt;
  void now;
  return undefined as unknown as MixState;
}
