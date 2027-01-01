import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { MixScheduleWeek } from "../mix-schedule";
import { loadRows } from "./call";

// This week's Midweek Mix and the next 8, soonest first.
export async function loadMixSchedule(): Promise<MixScheduleWeek[]> {
  const rows = await loadRows(await createClient(), "the prompt schedule", "admin_mix_schedule", undefined as never);
  return rows.map((row) => ({
    opensOn: row.opens_on,
    opensAt: row.opens_at,
    closesAt: row.closes_at,
    // Null when nobody has written one, whatever the generated types say.
    prompt: row.prompt as string | null,
    confirmed: row.confirmed,
  }));
}
