"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/features/admin/access";
import { syncPullRequests } from "./sync";

// "Sync now": copies the pull requests from GitHub straight away. The page
// then shows the new state, a failure included.
export async function syncNow(): Promise<{ error?: string }> {
  await requireAdmin();
  const result = await syncPullRequests();
  refresh();
  return result.ok ? {} : { error: "That sync didn’t work. Please try again in a few minutes." };
}

// Stub for /feature radia-agents-chat: replaced by the implementation.
export async function deleteChat(id: string): Promise<{ error?: string }> {
  void id;
  return {};
}

// Stub for /feature radia-agents-chat: replaced by the implementation.
export async function deletePlan(id: string): Promise<{ error?: string }> {
  void id;
  return {};
}
