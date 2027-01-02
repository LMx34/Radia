// What the app does so the database's log stays clean and its history in
// order: a mistake in a query arrives as data, not an error (an error would be
// logged with the query), and each sync says when it began reading GitHub.
import { beforeEach, expect, it, vi } from "vitest";
import { syncPullRequests } from "@/features/agents/sync";
import { database } from "./database";
import { github, rawPullRequest } from "./github";
import { watchLogs } from "./logs";
import { query } from "./tools-kit";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

let logs: () => string;
beforeEach(() => {
  logs = watchLogs();
  database.reset();
});

it("tells the agent what was wrong with its query, and logs none of it", async () => {
  database.answer("agent_query", [{ rows: [], truncated: false, problem: 'column "pickz" does not exist' }]);
  expect(await query("select pickz from reporting.people")).toEqual({ ok: false, content: expect.stringContaining('column "pickz" does not exist') });
  expect(logs()).not.toContain("pickz");
});

it("says when a sync began reading GitHub, not when it finished", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(Date.parse("2027-01-02T02:00:00Z"));
    github.reset();
    github.pulls = [rawPullRequest()];
    vi.stubGlobal("fetch", vi.fn((...args: Parameters<typeof github.fetch>) => {
      vi.setSystemTime(Date.parse("2027-01-02T02:00:30Z"));
      return github.fetch(...args);
    }));
    expect(await syncPullRequests()).toMatchObject({ ok: true });
    expect(database.callsOf("agent_save_sync").map((call) => call.args.p_read_at)).toEqual(["2027-01-02T02:00:00.000Z"]);
  } finally {
    vi.useRealTimers();
  }
});
