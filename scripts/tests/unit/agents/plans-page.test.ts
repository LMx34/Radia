// Radia Agents' saved plans (src/app/admin/agents/plans/page.tsx): the list,
// a plan's text, copying it for /feature, and deleting your own.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GONE, OTHER, store, type Plan } from "./chat-store";
import { all, wordsOf } from "../admin/outline";
import { resetHooks } from "../posts/hooks-kit";
import { signOut } from "../support/user";
import { browser, finished, hrefs, inLayout, openScreen } from "./chat-screen";
import { database } from "./database";
import { watchLogs } from "./logs";

vi.mock("react", async (original) => (await import("../posts/hooks-kit")).withTestHooks(await original<typeof import("react")>()));
vi.mock("react/jsx-runtime", async (original) => (await import("./server-tree")).withAsyncComponents(await original<Record<string, unknown>>()));
vi.mock("react/jsx-dev-runtime", async (original) => (await import("./server-tree")).withAsyncComponents(await original<Record<string, unknown>>()));
vi.mock("react-dom", async (original) => ({ ...(await original<object>()), useFormStatus: () => ({ pending: false, data: null, method: null, action: null }) }));
vi.mock("next/link", async () => ({ default: (await import("../admin/draw-page")).Link }));
vi.mock("next/navigation", async () => ({ ...(await import("../admin/draw-page")).navigation, usePathname: () => "/admin/agents/plans", useSearchParams: () => new URLSearchParams(at.search) }));
vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
const at = vi.hoisted(() => ({ search: "" }));
const actions = vi.hoisted(() => ({ syncNow: vi.fn(), deleteChat: vi.fn(), deletePlan: vi.fn() }));
vi.mock("@/features/agents/actions", () => actions);

const { default: PlansPage } = await import("@/app/admin/agents/plans/page");
const open = async (search: Record<string, string> = {}) => {
  at.search = new URLSearchParams(search).toString();
  return openScreen(await inLayout(PlansPage), search);
};

// The page with this plan open, however it opens: its text already there, a
// button, or a link to the page's own address for it.
async function openPlan({ title, plan }: Plan) {
  const screen = await open();
  const text = plan.split("\n")[0];
  if (screen.words().includes(text)) return screen;
  const link = all(screen.page(), "a").find((one) => wordsOf(one).includes(title) && one.attributes.href?.startsWith("/admin/agents/plans?"));
  if (link) {
    resetHooks();
    const opened = await open(Object.fromEntries(new URL(link.attributes.href, "https://radia.test").searchParams));
    expect(opened.words()).toContain(text);
    return opened;
  }
  await screen.press(new RegExp(title));
  expect(screen.words()).toContain(text);
  return screen;
}

beforeEach(() => {
  watchLogs();
  resetHooks();
  browser.reset();
  store.reset();
  actions.deletePlan.mockResolvedValue({});
});

describe("the list", () => {
  it("has every plan, the latest change first", async () => {
    store.plan({ title: "Older plan", updated_at: "2027-01-01T01:00:00Z" });
    store.plan({ title: "Newest plan", asked_by: OTHER, updated_at: "2027-01-02T01:00:00Z" });
    store.plan({ title: "Oldest plan", updated_at: "2026-12-01T01:00:00Z" });
    expect((await open()).words()).toMatch(/Newest plan[\s\S]*Older plan[\s\S]*Oldest plan/);
    expect(database.dataCalls.filter(({ by }) => by === "server")).toEqual([]);
  });

  it("says so when there aren't any", async () => {
    expect((await open()).words()).toMatch(/\bno plans\b|plans? yet/i);
  });
});

describe("a plan", () => {
  it("has its text, who asked for it and a link to its chat", async () => {
    const chat = store.chat();
    const plan = store.plan({ plan: "Add a tape deck to the stereo.", asked_by: OTHER, chat_id: chat.id });
    const screen = await openPlan(plan);
    expect(screen.words()).toContain("Otto Other");
    expect(hrefs(screen.page())).toContain(`/admin/agents?chat=${chat.id}`);
  });

  it("says its chat is gone, without a link, when it is", async () => {
    const screen = await openPlan(store.plan({ chat_id: null }));
    expect(hrefs(screen.page()).filter((href) => href.includes("?chat="))).toEqual([]);
    expect(screen.words()).toMatch(/chat[^.]*(delet|gone|no longer)|(delet|gone|no longer)[^.]*chat/i);
  });

  it("shows “Someone” when whoever asked has gone", async () => {
    const screen = await openPlan(store.plan({ asked_by: null }));
    expect(screen.words()).toContain("Someone");
    expect(screen.words()).not.toMatch(/\bnull\b|undefined/);
  });

  it("is copied exactly as it was written, ready for /feature", async () => {
    const plan = store.plan({ plan: "Add a **tape deck**\n\n- with a play button\n- and a “click”" });
    const screen = await openPlan({ ...plan, plan: "tape deck" });
    await screen.press(/copy for \/feature/i);
    await finished();
    expect(browser.copied).toEqual([`/feature ${plan.plan}`]);
  });
});

describe("deleting a plan", () => {
  it("asks first, then deletes it", async () => {
    const plan = store.plan();
    const screen = await openPlan(plan);
    const confirm = await screen.startDeleting();
    expect(actions.deletePlan).not.toHaveBeenCalled();
    await confirm();
    await finished();
    expect(actions.deletePlan.mock.calls.map(([given]) => given)).toEqual([plan.id]);
  });

  it("isn't offered for a plan someone else asked for, whoever started the chat", async () => {
    expect((await openPlan(store.plan())).labels(/delete/i).length).toBeGreaterThan(0);
    resetHooks();
    store.reset();
    const theirs = store.plan({ asked_by: OTHER, chat_id: store.chat().id });
    expect((await openPlan(theirs)).labels(/delete/i)).toEqual([]);
  });
});

it("opens only for an admin, and loads nothing for anyone else", async () => {
  store.plan({ title: "A tape deck" });
  expect((await open()).words()).toContain("A tape deck");
  const before = database.dataCalls.length;
  resetHooks();
  database.notAnAdmin();
  await expect(open()).rejects.toThrow("notFound");
  resetHooks();
  signOut();
  await expect(open({ plan: GONE })).rejects.toThrow("Redirected to /login");
  expect(database.dataCalls).toHaveLength(before);
});
