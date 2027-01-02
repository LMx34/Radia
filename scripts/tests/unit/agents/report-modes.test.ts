// Where a weekly report is real, where it's a made-up "Test report" with the
// real figures, and where none is started (src/features/agents/reports/write.ts).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { claude, KEY } from "./pretend-claude";
import { checkReport } from "@/features/agents/reports/shape";
import { signOut } from "../support/user";
import { callsTo } from "./chat-store";
import { database } from "./database";
import { watchLogs } from "./logs";
import { goodWords, reports, write, writes, written } from "./report-store";
import { NOW } from "./report-world";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
const notifications = vi.hoisted(() => ({ sendReportReady: vi.fn() }));
vi.mock("@/features/notifications/server", () => notifications);

// VERCEL_ENV is "production" on the live site, "preview" on a preview, and
// nothing on someone's own computer.
const at = (place: string | undefined, key: string | undefined) => {
  vi.stubEnv("VERCEL_ENV", place);
  vi.stubEnv("ANTHROPIC_API_KEY", key);
};

beforeEach(() => {
  watchLogs();
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
  vi.setSystemTime(NOW);
  reports.reset();
  database.notAnAdmin();
  signOut();
  notifications.sendReportReady.mockResolvedValue(2);
});
afterEach(() => void vi.useRealTimers());

it.each([
  ["a preview, even with a key", "preview", KEY],
  ["a preview without one", "preview", undefined],
  ["someone's computer without a key", undefined, undefined],
] as const)("makes a test report with the real figures on %s, without Claude, the spending or a notification", async (_where, place, key) => {
  at(place, key);
  const report = await written();
  expect(report).toMatchObject({ origin: "test", microdollars: 0, figures: { headline: { visits: { now: 154, before: 112 } } } });
  expect(checkReport(report.words)).toMatchObject({ ok: true });
  expect(claude.requests).toEqual([]);
  expect([...callsTo("agent_set_aside"), ...callsTo("agent_settle")]).toEqual([]);
  expect(notifications.sendReportReady).not.toHaveBeenCalled();
});

it("starts none on the live site without a key, and a real one with it", async () => {
  at("production", undefined);
  expect((await write()).state).toBe("nothing");
  expect(callsTo("agent_start_report")).toEqual([]);
  expect(reports.all).toEqual([]);
  at("production", KEY);
  claude.replies = [writes(goodWords())];
  expect((await written()).origin).toBe("written");
  expect(claude.requests).toHaveLength(1);
});
