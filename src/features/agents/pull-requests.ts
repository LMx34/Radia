import { z } from "zod";

// What Radia Agents keeps of a pull request from GitHub. Pure.

export const GITHUB_REPO = "LMx34/Radia";
export const pullRequestUrl = (number: number) => `https://github.com/${GITHUB_REPO}/pull/${number}`;

// Long enough to say what changed, short enough to be cheap to read.
const MAX_DESCRIPTION = 8_000;

// The names the database's functions use, and what agent_save_sync is given.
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

const moment = z.string().refine((text) => !Number.isNaN(Date.parse(text)));
const RAW = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  body: z.string().nullish(),
  state: z.enum(["open", "closed"]),
  user: z.object({ login: z.string(), type: z.string().optional() }).nullish(), // null once an account is deleted
  author_association: z.string().optional(),
  labels: z.array(z.object({ name: z.string() })).default([]),
  created_at: moment,
  updated_at: moment,
  merged_at: moment.nullish(),
});

// Anyone can open a pull request on a public repository, and could write one
// to mislead the agent. So open ones count only from people with access to
// it. A merged one was accepted by one of them, whoever wrote it.
const TEAM = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

// One pull request as GitHub sends it, ready to store; or just its number if
// it shouldn't be kept; or null if it isn't a pull request at all.
export function tidyPullRequest(raw: unknown): TidyPullRequest {
  const parsed = RAW.safeParse(raw);
  if (!parsed.success) return null;
  const pull = parsed.data;
  const merged = Boolean(pull.merged_at);
  const fromTeam = TEAM.has(pull.author_association ?? "") && pull.user?.type !== "Bot";
  if (!merged && !(pull.state === "open" && fromTeam)) return { keep: false, number: pull.number };
  return {
    keep: true,
    pullRequest: {
      number: pull.number,
      title: storable(pull.title),
      description: tidyDescription(pull.body ?? "") || null,
      author: pull.user?.login ?? "ghost",
      labels: pull.labels.map((label) => storable(label.name)),
      state: merged ? "merged" : "open",
      opened_at: pull.created_at,
      merged_at: pull.merged_at ?? null,
      updated_at: pull.updated_at,
    },
  };
}

// Without HTML comments (one left unfinished runs to the end, as on GitHub),
// then cut.
function tidyDescription(body: string): string {
  return storable(body.replace(/<!--[\s\S]*?(?:-->|$)/g, "").trim().slice(0, MAX_DESCRIPTION));
}

// Postgres can't store a null character, or half of an emoji (which cutting
// the text can leave).
const storable = (text: string) => text.replaceAll("\0", "").toWellFormed();
