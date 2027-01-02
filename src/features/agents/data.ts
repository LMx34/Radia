import "server-only";
import { loadRow, loadRows } from "@/features/admin/data/call";
import { createClient } from "@/lib/supabase/server";

// What the Radia Agents page shows, loaded as the logged-in person, so the
// database checks for itself that they're an admin.

export type Spending = { chat: number; report: number }; // US dollars, this month

export async function loadSpending(): Promise<Spending> {
  const row = await loadRow(await createClient(), "the spending", "agent_month_spending", undefined as never);
  return { chat: (row?.chat_microdollars ?? 0) / 1_000_000, report: (row?.report_microdollars ?? 0) / 1_000_000 };
}

export type History = {
  lastSyncedAt: string | null;
  failedSince: boolean; // the latest sync failed
  merged: number;
  open: number;
  latest: { number: number; title: string; author: string; state: string; openedAt: string; mergedAt: string | null }[];
};

export async function loadHistory(): Promise<History> {
  const db = await createClient();
  const [status, latest] = await Promise.all([
    loadRow(db, "the sync's status", "agent_sync_status", undefined as never),
    // Null means any, whatever the generated types say.
    loadRows(db, "the pull requests", "agent_search_pull_requests", { p_words: null, p_state: null, p_from: null, p_to: null } as never),
  ]);
  const lastSyncedAt = (status?.last_synced_at as string | null | undefined) ?? null;
  const lastFailedAt = (status?.last_failed_at as string | null | undefined) ?? null;
  return {
    lastSyncedAt,
    failedSince: lastFailedAt !== null && Date.parse(lastFailedAt) > Date.parse(lastSyncedAt ?? "1970-01-01"),
    merged: status?.merged ?? 0,
    open: status?.open ?? 0,
    latest: latest.map((pull) => ({
      number: pull.number,
      title: pull.title,
      author: pull.author,
      state: pull.state,
      openedAt: pull.opened_at,
      mergedAt: (pull.merged_at as string | null) ?? null,
    })),
  };
}
