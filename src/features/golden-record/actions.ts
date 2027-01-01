"use server";

// Stub for /feature golden-record: replaced by the implementation.
export async function setGoldenRecord(pickId: string, chosen: boolean): Promise<{ ok: boolean }> {
  void pickId;
  void chosen;
  return { ok: false };
}

// Stub for /feature golden-record: replaced by the implementation.
export async function saveGoldenIntroSeen(): Promise<{ saved: boolean }> {
  return { saved: false };
}
