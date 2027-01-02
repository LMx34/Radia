// The links at the top of the Radia Agents tab: Chat, Plans, and Data and
// spending, the same on all three pages.
import { beforeEach, expect, it, vi } from "vitest";
import { store } from "./chat-store";
import { resetHooks } from "../posts/hooks-kit";
import { browser, inLayout, linkTo, openScreen } from "./chat-screen";
import { database } from "./database";
import { watchLogs } from "./logs";

vi.mock("react", async (original) => (await import("../posts/hooks-kit")).withTestHooks(await original<typeof import("react")>()));
vi.mock("react/jsx-runtime", async (original) => (await import("./server-tree")).withAsyncComponents(await original<Record<string, unknown>>()));
vi.mock("react/jsx-dev-runtime", async (original) => (await import("./server-tree")).withAsyncComponents(await original<Record<string, unknown>>()));
vi.mock("react-dom", async (original) => ({ ...(await original<object>()), useFormStatus: () => ({ pending: false, data: null, method: null, action: null }) }));
vi.mock("next/link", async () => ({ default: (await import("../admin/draw-page")).Link }));
vi.mock("next/navigation", async () => ({ ...(await import("../admin/draw-page")).navigation, usePathname: () => at.path, useSearchParams: () => new URLSearchParams(at.search) }));
vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
const at = vi.hoisted(() => ({ search: "", path: "" }));
const actions = vi.hoisted(() => ({ syncNow: vi.fn(), deleteChat: vi.fn(), deletePlan: vi.fn() }));
vi.mock("@/features/agents/actions", () => actions);

const PAGES = {
  "/admin/agents": () => import("@/app/admin/agents/page"),
  "/admin/agents/plans": () => import("@/app/admin/agents/plans/page"),
  "/admin/agents/data": () => import("@/app/admin/agents/data/page"),
};

beforeEach(() => {
  watchLogs();
  resetHooks();
  browser.reset();
  store.reset();
  database.answer("agent_month_spending", [{ chat_microdollars: 0, report_microdollars: 0 }]);
  database.answer("agent_sync_status", [{ last_synced_at: null, last_failed_at: null, merged: 0, open: 0 }]);
  database.answer("agent_search_pull_requests", []);
});

it.each(Object.keys(PAGES) as (keyof typeof PAGES)[])("are at the top of %s", async (path) => {
  at.path = path;
  const { default: Page } = await PAGES[path]();
  const page = (await openScreen(await inLayout(Page))).page();
  expect(linkTo(page, "/admin/agents")).toContain("Chat");
  expect(linkTo(page, "/admin/agents/plans")).toContain("Plans");
  expect(linkTo(page, "/admin/agents/data")).toContain("Data and spending");
});
