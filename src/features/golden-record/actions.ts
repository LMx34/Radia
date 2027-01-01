"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/features/auth/current-user";
import { callRpc, logError } from "@/lib/db";
import { isUuid } from "@/lib/ids";
import { createClient } from "@/lib/supabase/server";

// Gives your golden record for that week to a pick (moving it, if it's on
// another), or takes it back from it, as you. The database refuses your own
// pick, one you can't see, and a week that's over. Says whether it worked, so
// the post (already gold on screen) can go back if it didn't.
export async function setGoldenRecord(pickId: string, chosen: boolean): Promise<{ ok: boolean }> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isUuid(pickId)) return { ok: false };

  try {
    const name = chosen ? "give_golden_record" : "take_back_golden_record";
    await callRpc(await createClient(), name, { p_pick_id: pickId });
  } catch (error) {
    logError(error, "Saving a golden record failed:");
    return { ok: false };
  }

  refresh();
  return { ok: true };
}

// Remembers on the account that "Meet the golden record" has been seen, so it
// never shows again on any device. Never throws: the device remembers too.
export async function saveGoldenIntroSeen(): Promise<{ saved: boolean }> {
  try {
    if (!(await getCurrentUser())) return { saved: false };
    await callRpc(await createClient(), "set_my_preference", { key: "goldenRecordIntro", value: "seen" });
    return { saved: true };
  } catch (error) {
    logError(error, "Saving that the golden record's introduction was seen failed:");
    return { saved: false };
  }
}
