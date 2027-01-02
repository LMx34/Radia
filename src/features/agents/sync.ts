import "server-only";
import type { Json } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { GITHUB_REPO, tidyPullRequest, type PullRequest } from "./pull-requests";

export type SyncResult = { ok: true; saved: number; removed: number } | { ok: false };

const PAGE_SIZE = 100; // the most GitHub gives at once
const MAX_PAGES = 100;

// Copies Radia's pull requests from GitHub into the database, for the timer
// and "Sync now". It reads every one each time (a few requests), so a missed
// or failed sync puts itself right at the next. Nothing is stored unless all
// of it was read. What pull requests say is never logged.
export async function syncPullRequests(): Promise<SyncResult> {
  const db = createAdminClient();
  const readAt = new Date().toISOString();
  try {
    const { keep, remove } = await readPullRequests();
    const { error } = await db.rpc("agent_save_sync", { p_pull_requests: keep as unknown as Json, p_remove: remove, p_read_at: readAt });
    if (error) throw new SyncError(`the database refused them (${error.code})`);
    return { ok: true, saved: keep.length, removed: remove.length };
  } catch (error) {
    // Only our own messages: others could quote a pull request.
    console.error("Syncing the pull requests failed:", error instanceof SyncError ? error.message : "GitHub or the database couldn't be reached");
    await recordFailure(db);
    return { ok: false };
  }
}

class SyncError extends Error {}

async function recordFailure(db: ReturnType<typeof createAdminClient>) {
  try {
    const { error } = await db.rpc("agent_sync_failed");
    if (error) console.error("Recording the failed sync failed too:", error.code);
  } catch {
    console.error("Recording the failed sync failed too");
  }
}

async function readPullRequests(): Promise<{ keep: PullRequest[]; remove: number[] }> {
  // By number, as one can appear twice if another is opened while reading.
  const keep = new Map<number, PullRequest>();
  const remove = new Set<number>();
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const pulls = await readPage(page);
    for (const raw of pulls) {
      const tidied = tidyPullRequest(raw);
      if (!tidied) throw new SyncError("GitHub sent something that isn't a pull request");
      if (tidied.keep) keep.set(tidied.pullRequest.number, tidied.pullRequest);
      else remove.add(tidied.number);
    }
    if (pulls.length < PAGE_SIZE) return { keep: [...keep.values()], remove: [...remove] };
  }
  throw new SyncError("GitHub sent more pages than expected");
}

// Oldest first, so the pages don't shift when a new one is opened.
async function readPage(page: number): Promise<unknown[]> {
  const url = new URL(`https://api.github.com/repos/${GITHUB_REPO}/pulls`);
  url.search = new URLSearchParams({ state: "all", sort: "created", direction: "asc", per_page: String(PAGE_SIZE), page: String(page) }).toString();
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  // The repository is public, so no key is needed. Without one GitHub counts
  // requests by address, and Vercel's are shared, so one can be set if that
  // limit is ever reached (read-only, public repositories).
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

  const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new SyncError(`GitHub answered ${response.status}`);
  const body: unknown = await response.json().catch(() => null);
  if (!Array.isArray(body)) throw new SyncError("GitHub didn't send a list");
  return body;
}
