"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/features/admin/access";
import { createClient } from "@/lib/supabase/server";
import { syncPullRequests } from "./sync";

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

// Stub for /feature radia-agents-reports: replaced by the implementation.
export async function writeReportNow(): Promise<{ error?: string }> {
  return {};
}

// Stub for /feature radia-agents-reports: replaced by the implementation.
export async function markRecommendation(id: string, status: "open" | "done" | "dropped", note: string): Promise<{ error?: string }> {
  void [id, status, note];
  return {};
}
