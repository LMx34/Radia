// Copying the pull requests from GitHub (src/features/agents/sync.ts), against
// a pretend GitHub and a pretend database. What's stored is the database's
// part (scripts/tests/database/rules.mjs): here it's what it's asked to store.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { syncPullRequests } from "@/features/agents/sync";
import { database } from "./database";
import { CLOSED_UNMERGED, github, rawPullRequest, STILL_OPEN } from "./github";
import { watchLogs } from "./logs";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

const SAVE = "agent_save_sync";
const FAILED = "agent_sync_failed";
type Saved = { number: number; state: string };
const saved = () => database.callsOf(SAVE).flatMap((call) => call.args.p_pull_requests as Saved[]);
const removed = () => database.callsOf(SAVE).flatMap((call) => (call.args.p_remove as number[] | null) ?? []);
const numbers = (rows: { number: number }[]) => rows.map((row) => row.number).sort((one, other) => one - other);
const status = (changes: object = {}) => [{ last_synced_at: null, last_failed_at: null, merged: 0, open: 0, ...changes }];

let logs: () => string;
beforeEach(() => {
  logs = watchLogs();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2027-01-02T02:00:00Z"));
  database.reset();
  database.answer("agent_sync_status", status());
  github.reset();
  vi.stubGlobal("fetch", vi.fn(github.fetch));
  return () => vi.useRealTimers();
});

describe("a sync", () => {
  it("loads every pull request the first time, 100 at a time, each once", async () => {
    github.pulls = Array.from({ length: 250 }, (_, index) =>
      rawPullRequest({ number: index + 1, created_at: new Date(Date.UTC(2026, 10, 1) + index * 3_600_000).toISOString() }),
    );
    expect(await syncPullRequests()).toEqual({ ok: true, saved: 250, removed: 0 });
    expect(numbers(saved())).toEqual(Array.from({ length: 250 }, (_, index) => index + 1));
  });

  it("stores the merged ones and the team's open ones, and nobody else's", async () => {
    github.pulls = [
      rawPullRequest({ number: 1, author_association: "NONE" }),
      rawPullRequest({ number: 2, ...STILL_OPEN }),
      rawPullRequest({ number: 3, ...STILL_OPEN, author_association: "NONE" }),
      rawPullRequest({ number: 4, ...STILL_OPEN, author_association: "CONTRIBUTOR", user: { login: "dependabot[bot]", type: "Bot" } }),
      rawPullRequest({ number: 5, ...CLOSED_UNMERGED }),
    ];
    expect(await syncPullRequests()).toMatchObject({ ok: true, saved: 2 });
    expect(saved()).toEqual(expect.arrayContaining([expect.objectContaining({ number: 1, state: "merged" }), expect.objectContaining({ number: 2, state: "open" })]));
    expect(numbers(saved())).toEqual([1, 2]);
  });

  it("stores them tidied, with their labels and times", async () => {
    github.pulls = [rawPullRequest({ number: 8, title: "The stereo", body: "<!-- hidden -->New dials", labels: [{ name: "design" }] })];
    await syncPullRequests();
    expect(saved()).toEqual([
      {
        number: 8,
        title: "The stereo",
        description: "New dials",
        author: "benbalth04",
        labels: ["design"],
        state: "merged",
        opened_at: expect.stringMatching(/^2026-12-10T01:00:00/),
        merged_at: expect.stringMatching(/^2026-12-11T02:00:00/),
        updated_at: expect.stringMatching(/^2026-12-11T03:00:00/),
      },
    ]);
  });

  it("sends an open one that has since been merged as merged, and removes one closed without merging", async () => {
    database.answer("agent_sync_status", status({ last_synced_at: "2027-01-01T17:45:00Z", merged: 1, open: 2 }));
    const since = { updated_at: "2027-01-02T01:00:00Z", closed_at: "2027-01-02T01:00:00Z" };
    github.pulls = [
      rawPullRequest({ number: 20 }),
      rawPullRequest({ number: 21, ...since, merged_at: "2027-01-02T01:00:00Z" }),
      rawPullRequest({ number: 22, ...CLOSED_UNMERGED, ...since }),
    ];
    expect(await syncPullRequests()).toMatchObject({ ok: true, removed: 1 });
    expect(saved()).toContainEqual(expect.objectContaining({ number: 21, state: "merged" }));
    expect(removed()).toEqual([22]);
    expect(numbers(saved())).not.toContain(22);
  });

  it("writes as the app's server, as nobody signed in may", async () => {
    github.pulls = [rawPullRequest()];
    await syncPullRequests();
    expect(database.callsOf(SAVE).map((call) => call.by)).toEqual(["server"]);
    expect(database.callsOf(FAILED)).toEqual([]);
  });
});

const list = (body: unknown, init?: ResponseInit) => () => new Response(typeof body === "string" ? body : JSON.stringify(body), init);
const SECRET_TITLE = "Zanzibar marmalade";

describe("when GitHub fails or answers with something unexpected", () => {
  it.each<[string, () => Response]>([
    ["it can't be reached", () => { throw new TypeError("fetch failed"); }],
    ["a server error", list("Bad gateway", { status: 502 })],
    ["the rate limit", list({ message: "API rate limit exceeded" }, { status: 403 })],
    ["a page rather than data", list("<html>Unicorn!</html>", { status: 200 })],
    ["something other than a list", list({ message: "Moved" }, { status: 200 })],
    ["a list with something in it that isn't a pull request", list([rawPullRequest({ title: SECRET_TITLE }), { id: 3 }], { status: 200 })],
  ])("stores nothing and records the failure (%s)", async (_name, answer) => {
    github.instead = answer;
    expect(await syncPullRequests()).toEqual({ ok: false });
    expect(database.callsOf(SAVE)).toEqual([]);
    expect(database.callsOf(FAILED).map((call) => call.by)).toEqual(["server"]);
    expect(logs()).not.toContain(SECRET_TITLE);
  });

  it("stores nothing when only a later page fails", async () => {
    github.pulls = Array.from({ length: 150 }, (_, index) => rawPullRequest({ number: index + 1 }));
    let asked = 0;
    github.instead = () => (++asked > 1 ? new Response("down", { status: 500 }) : null);
    expect(await syncPullRequests()).toEqual({ ok: false });
    expect(database.callsOf(SAVE)).toEqual([]);
    expect(database.callsOf(FAILED)).toHaveLength(1);
  });
});

it("fails, and records it, when the database can't save, without logging what the pull requests say", async () => {
  github.pulls = [rawPullRequest({ title: SECRET_TITLE })];
  database.fail(SAVE, { code: "XX000", message: `down while saving ${SECRET_TITLE}` });
  expect(await syncPullRequests()).toEqual({ ok: false });
  expect(database.callsOf(SAVE)).toHaveLength(1);
  expect(database.callsOf(FAILED)).toHaveLength(1);
  expect(logs()).not.toContain(SECRET_TITLE);
});
