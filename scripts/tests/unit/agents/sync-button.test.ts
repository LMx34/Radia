// Pressing "Sync now" on Radia Agents' "Data and spending" page syncs, and opening the page
// doesn't. There's no browser here, so the page is drawn by ./server-tree.ts.
// What syncNow itself does is in sync-now.test.ts.
import { beforeEach, expect, it, vi } from "vitest";
import { resetHooks } from "../posts/hooks-kit";
import { database } from "./database";
import { openTree } from "./server-tree";

vi.mock("react", async (original) => (await import("../posts/hooks-kit")).withTestHooks(await original<typeof import("react")>()));
vi.mock("react/jsx-runtime", async (original) => (await import("./server-tree")).withAsyncComponents(await original<Record<string, unknown>>()));
vi.mock("react/jsx-dev-runtime", async (original) => (await import("./server-tree")).withAsyncComponents(await original<Record<string, unknown>>()));
vi.mock("react-dom", async (original) => ({ ...(await original<object>()), useFormStatus: () => ({ pending: false, data: null, method: null, action: null }) }));
vi.mock("next/link", async () => ({ default: (await import("../admin/draw-page")).Link }));
vi.mock("next/navigation", async () => (await import("../admin/draw-page")).navigation);
vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
const actions = vi.hoisted(() => ({ syncNow: vi.fn() }));
vi.mock("@/features/agents/actions", () => actions);

const { default: AgentsDataPage } = await import("@/app/admin/agents/data/page");

beforeEach(() => {
  resetHooks();
  actions.syncNow.mockResolvedValue({});
  database.reset();
  database.answer("agent_month_spending", [{ chat_microdollars: 0, report_microdollars: 0 }]);
  database.answer("agent_sync_status", [{ last_synced_at: null, last_failed_at: null, merged: 0, open: 0 }]);
  database.answer("agent_search_pull_requests", []);
});

it("syncs once when Sync now is pressed, and not before", async () => {
  const page = await openTree(AgentsDataPage);
  expect(actions.syncNow).not.toHaveBeenCalled();
  await page.press("Sync now");
  expect(actions.syncNow).toHaveBeenCalledTimes(1);
});
