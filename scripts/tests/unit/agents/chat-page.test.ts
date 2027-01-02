// Radia Agents' chat (src/app/admin/agents/page.tsx), as an admin finds it:
// everyone's chats, and the open one with its questions, answers and costs.
// The chats are made by really asking (./chat-store.ts). Using it is in
// chat-box.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { blocksOf, claude, lookUp, says } from "./pretend-claude";
import { ask, GONE, OTHER, store } from "./chat-store";
import { all, wordsOf } from "../admin/outline";
import { resetHooks } from "../posts/hooks-kit";
import { signOut } from "../support/user";
import { browser, hrefs, inLayout, linkTo, openScreen } from "./chat-screen";
import { database } from "./database";
import { watchLogs } from "./logs";
import { sqlInput } from "./tools-kit";

vi.mock("react", async (original) => (await import("../posts/hooks-kit")).withTestHooks(await original<typeof import("react")>()));
vi.mock("react/jsx-runtime", async (original) => (await import("./server-tree")).withAsyncComponents(await original<Record<string, unknown>>()));
vi.mock("react/jsx-dev-runtime", async (original) => (await import("./server-tree")).withAsyncComponents(await original<Record<string, unknown>>()));
vi.mock("react-dom", async (original) => ({ ...(await original<object>()), useFormStatus: () => ({ pending: false, data: null, method: null, action: null }) }));
vi.mock("next/link", async () => ({ default: (await import("../admin/draw-page")).Link }));
vi.mock("next/navigation", async () => ({ ...(await import("../admin/draw-page")).navigation, usePathname: () => "/admin/agents", useSearchParams: () => new URLSearchParams(at.search) }));
vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
const at = vi.hoisted(() => ({ search: "" }));
const actions = vi.hoisted(() => ({ syncNow: vi.fn(), deleteChat: vi.fn(), deletePlan: vi.fn() }));
vi.mock("@/features/agents/actions", () => actions);

const { default: AdminAgentsPage } = await import("@/app/admin/agents/page");
const open = async (chat?: string) => {
  at.search = chat ? `chat=${chat}` : "";
  return openScreen(await inLayout(AdminAgentsPage), chat ? { chat } : {});
};

beforeEach(() => {
  watchLogs();
  resetHooks();
  browser.reset();
  store.reset();
});

describe("the list of chats", () => {
  it("has everyone's, newest activity first, each opening its chat", async () => {
    const older = store.chat({ title: "Who came back?", last_message_at: "2027-01-01T01:00:00Z" });
    const newest = store.chat({ title: "How did the mix go?", started_by: OTHER, last_message_at: "2027-01-02T01:00:00Z" });
    const oldest = store.chat({ title: "What shipped?", last_message_at: "2026-12-30T01:00:00Z" });
    const page = (await open()).page();
    const chats = hrefs(page).filter((href) => href.includes("?chat="));
    expect(chats).toEqual([newest, older, oldest].map(({ id }) => `/admin/agents?chat=${id}`));
    for (const { id, title } of [newest, older, oldest]) expect(linkTo(page, `/admin/agents?chat=${id}`)[0]).toContain(title);
  });

  it("says so when there aren't any", async () => {
    expect((await open()).words()).toMatch(/\bno chats\b|chats? yet/i);
  });
});

describe("a new chat", () => {
  it("has an empty message box, and a few example questions", async () => {
    const screen = await open();
    expect(screen.box().props.value ?? "").toBe("");
    expect(screen.labels(/\?$/).length).toBeGreaterThanOrEqual(2);
  });

});

describe("the notice above the message box", () => {
  it.each([
    ["a new chat", () => undefined],
    ["your own open chat", () => store.talked().id],
    ["an open chat someone else started", () => store.talked({ started_by: OTHER }).id],
  ])("says that questions go to Claude, so no names or private details (%s)", async (_which, chat) => {
    const screen = await open(chat());
    screen.box();
    const markup = screen.html();
    const above = markup.slice(0, markup.indexOf("<textarea")).replace(/<[^>]+>/g, " ");
    expect(above).toMatch(/Claude/);
    expect(above).toMatch(/names/i);
    expect(above).toMatch(/private/i);
  });
});

describe("an open chat", () => {
  it("shows each question with who asked it, each answer formatted, and what it cost", async () => {
    claude.replies = [
      { ...lookUp("query_analytics", sqlInput("select 1 as one")), usage: { input_tokens: 5_000, output_tokens: 0 } },
      says("There are **twelve accounts**.", { usage: { input_tokens: 0, output_tokens: 2_000 } }),
      says("Three groups.", { usage: { input_tokens: 0, output_tokens: 7_000 } }),
    ];
    await ask("How many accounts are there?");
    const chat = store.only();
    await ask("And how many groups?", { chat, askedBy: OTHER });
    const screen = await open(chat.id);
    const words = screen.words();
    // Who asked is beside their own question, above or below it.
    const first = words.slice(0, words.indexOf("twelve accounts"));
    const second = words.slice(words.indexOf("twelve accounts"), words.indexOf("Three groups"));
    for (const part of ["Ada Admin", "How many accounts are there?"]) expect(first).toContain(part);
    for (const part of ["Otto Other", "And how many groups?"]) expect(second).toContain(part);
    expect(second).not.toContain("Ada Admin");
    expect(all(screen.page(), "strong").map(wordsOf)).toContain("twelve accounts");
    // The first answer's two calls together, then the second's.
    expect(words).toMatch(/twelve accounts[\s\S]*\b3(\.0+)?\s?(¢|c\b|US cents|cents)[\s\S]*Three groups[\s\S]*\b7(\.0+)?\s?(¢|c\b|US cents|cents)/);
    screen.box();
  });

  it("reads everything as the logged-in admin, so the database checks too", async () => {
    await ask("How many accounts are there?");
    const { id } = store.only();
    const before = database.dataCalls.length;
    expect((await open(id)).words()).toContain("How many accounts are there?");
    const reads = database.dataCalls.slice(before);
    expect(reads.map(({ name }) => name)).toEqual(expect.arrayContaining(["agent_list_chats", "agent_read_chat"]));
    expect(reads.filter(({ by }) => by === "server")).toEqual([]);
  });

  it("shows “Someone” for a person whose account is gone", async () => {
    await ask("How many accounts are there?");
    const chat = store.only();
    chat.started_by = null;
    for (const message of chat.messages) message.asked_by = null;
    const words = (await open(chat.id)).words();
    expect(words).toContain("How many accounts are there?");
    expect(words).toContain("Someone");
    expect(words).not.toMatch(/Ada Admin|\bnull\b|undefined/);
  });

  it.each([
    ["before the first step", []],
    ["after a look-up", [lookUp("query_analytics", sqlInput("select 1 as one"))]],
  ])("offers Try again when its last question was never answered (%s)", async (_when, steps) => {
    claude.replies = [...steps, { status: 529 }];
    await ask("How many accounts are there?");
    const screen = await open(store.only().id);
    expect(screen.words()).toContain("How many accounts are there?");
    expect(screen.labels(/try again/i)).toHaveLength(1);
  });

  it("doesn't offer it once it's answered", async () => {
    await ask("How many accounts are there?");
    const chat = store.only();
    expect(store.saved(chat).flatMap(blocksOf).length).toBeGreaterThan(1);
    const screen = await open(chat.id);
    expect(screen.words()).toContain("Here you are.");
    expect(screen.labels(/try again/i)).toEqual([]);
  });

  it.each([["one that was deleted", GONE], ["an address that isn't a chat's", "nonsense"]])("has a sensible message for %s", async (_what, id) => {
    const words = (await open(id)).words();
    expect(words).toMatch(/delet|gone|exist|find/i);
    expect(words).not.toMatch(/22P02|uuid|undefined/);
  });
});

describe("who can open it", () => {
  it("only an admin: nothing is loaded for anyone else", async () => {
    const chat = store.chat({ title: "Who came back?" });
    expect((await open(chat.id)).words()).toContain("Who came back?");
    const before = database.dataCalls.length;
    resetHooks();
    database.notAnAdmin();
    await expect(open(chat.id)).rejects.toThrow("notFound");
    resetHooks();
    signOut();
    await expect(open(chat.id)).rejects.toThrow("Redirected to /login");
    expect(database.dataCalls).toHaveLength(before);
  });
});
