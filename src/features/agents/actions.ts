"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/features/admin/access";
import { createClient } from "@/lib/supabase/server";
import { claudeMode } from "./claude";
import { MAX_NOTE } from "./limits";
import { latestReportable } from "./reports/when";
import { startReport } from "./reports/write";
import { syncPullRequests } from "./sync";
import { storable } from "./text";

// "Sync now": copies the pull requests from GitHub straight away. The page
// then shows the new state, a failure included.
export async function syncNow(): Promise<{ error?: string }> {
  await requireAdmin();
  const result = await syncPullRequests();
  refresh();
  return result.ok ? {} : { error: "That sync didn’t work. Please try again in a few minutes." };
}

// Delete a chat you started, or a plan you asked for. The database checks that
// it's yours.
export async function deleteChat(id: string): Promise<{ error?: string }> {
  await requireAdmin();
  const { error } = await (await createClient()).rpc("agent_delete_chat", { p_chat_id: id });
  return deleted("chat", error);
}

export async function deletePlan(id: string): Promise<{ error?: string }> {
  await requireAdmin();
  const { error } = await (await createClient()).rpc("agent_delete_plan", { p_plan_id: id });
  return deleted("plan", error);
}

function deleted(what: string, error: { code?: string } | null): { error?: string } {
  if (error) {
    console.error(`Deleting a Radia Agents ${what} failed:`, error.code);
    return { error: `That ${what} couldn’t be deleted. Please try again.` };
  }
  refresh();
  return {};
}

// "Write it now", and "Try again" when it failed: starts the latest reveal's
// report. It's finished after this has answered, as that can take minutes.
export async function writeReportNow(): Promise<{ error?: string }> {
  await requireAdmin();
  if (claudeMode() === "off") return { error: "Radia Agents isn’t set up yet: it needs a key for Claude." };
  if (!latestReportable(Date.now()).ready) return { error: "A report can be written once the reveal is 24 hours old." };
  const finish = await startReport({ now: Date.now(), again: true });
  if (!finish) return { error: "It couldn’t be started. It may be there already, or being written now: reload the page to see." };
  after(finish);
  refresh();
  return {};
}

const MARK = z.object({ id: z.guid(), status: z.enum(["open", "done", "dropped"]), note: z.string().max(MAX_NOTE) });

// Says what became of a recommendation. The last one counts.
export async function markRecommendation(id: string, status: "open" | "done" | "dropped", note: string): Promise<{ error?: string }> {
  await requireAdmin();
  const given = MARK.safeParse({ id, status, note });
  if (!given.success) return { error: `That couldn’t be saved. A note can be up to ${MAX_NOTE} characters.` };
  const failed = { error: "That couldn’t be saved. Please try again." };
  try {
    const { error } = await (await createClient()).rpc("agent_mark_recommendation", { p_id: given.data.id, p_status: given.data.status, p_note: storable(given.data.note) });
    if (error) {
      console.error("Marking a recommendation failed:", error.code);
      return failed;
    }
  } catch {
    console.error("Marking a recommendation failed: unreachable");
    return failed;
  }
  refresh();
  return {};
}
