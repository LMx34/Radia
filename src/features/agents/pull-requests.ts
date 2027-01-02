// Stub for /feature radia-agents-data: replaced by the implementation.
// The same names as the database's functions use, and what agent_save_sync is given.
export type PullRequest = {
  number: number;
  title: string;
  description: string | null;
  author: string;
  labels: string[];
  state: "open" | "merged";
  opened_at: string;
  merged_at: string | null;
  updated_at: string;
};

export type TidyPullRequest = { keep: true; pullRequest: PullRequest } | { keep: false; number: number } | null;

export function tidyPullRequest(raw: unknown): TidyPullRequest {
  void raw;
  return null;
}
