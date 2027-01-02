// Using the chat on src/app/admin/agents/page.tsx: asking, watching the answer
// arrive, trying again and deleting. The address it asks is a pretend one
// (./chat-screen.ts); the real one is in chat-route.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OTHER, store } from "./chat-store";
import { resetHooks } from "../posts/hooks-kit";
import { address, browser, finished, inLayout, openScreen, tick } from "./chat-screen";
import { watchLogs } from "./logs";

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
const NEW = "00000000-0000-4000-8000-00000000abcd";

beforeEach(() => {
  watchLogs();
  resetHooks();
  store.reset();
  browser.reset();
  address.reset();
  actions.deleteChat.mockResolvedValue({});
});

describe("asking", () => {
  it("sends what was typed, as a new chat", async () => {
    const screen = await open();
    screen.type("How many accounts are there?");
    await screen.send();
    expect(address.asked).toEqual([{ url: "/api/agents/chat", method: "POST", body: { chatId: null, question: "How many accounts are there?" } }]);
    expect(screen.words()).toContain("How many accounts are there?");
  });

  it("sends it to the chat that's open", async () => {
    const chat = store.talked({ started_by: OTHER });
    const screen = await open(chat.id);
    screen.type("And groups?");
    await screen.send();
    expect(address.asked.map(({ body }) => body)).toEqual([{ chatId: chat.id, question: "And groups?" }]);
  });

  it("can start from an example question", async () => {
    const screen = await open();
    const examples = screen.labels(/\?$/);
    expect(examples.length).toBeGreaterThan(0);
    const [example] = examples;
    await screen.press(new RegExp(`^${example.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    const asked = (address.asked[0]?.body as { question?: string } | undefined)?.question ?? screen.box().props.value;
    expect(asked).toBe(example);
  });

  it("shows the answer as it arrives, however the lines are split up", async () => {
    const screen = await open();
    screen.type("How many accounts are there?");
    await screen.send();
    await address.say({ type: "chat", id: NEW }, { type: "text", text: "There are " });
    expect(screen.words()).toContain("There are");
    const line = new TextEncoder().encode(`${JSON.stringify({ type: "text", text: "twelve – café" })}\n`);
    for (const byte of line) address.streams.at(-1)!.enqueue(Uint8Array.of(byte));
    await vi.waitFor(() => expect(screen.words()).toContain("There are twelve – café"));
  });

  it("says what's being looked up while it is", async () => {
    const screen = await open();
    screen.type("How is retention?");
    await screen.send();
    await address.say({ type: "chat", id: NEW }, { type: "looking", what: "Looking at the retention figures…" });
    expect(screen.words()).toContain("Looking at the retention figures…");
  });

  it("says what the answer cost, in US cents, as soon as it's finished", async () => {
    const screen = await open();
    screen.type("How many accounts are there?");
    await screen.send();
    await address.say({ type: "chat", id: NEW }, { type: "text", text: "There are twelve." }, { type: "done", cents: 1.5 });
    expect(screen.words()).toMatch(/There are twelve\.[\s\S]*\b1\.50*\s?(¢|c\b|US cents|cents)/);
  });

  it("can't be sent twice while the answer is being written", async () => {
    const screen = await open();
    screen.type("How many accounts are there?");
    await screen.send();
    await address.say({ type: "chat", id: NEW }, { type: "text", text: "There are" });
    screen.type("And groups?");
    if (screen.canSend()) await screen.send();
    expect(address.asked).toHaveLength(1);
  });
});

describe("when it goes wrong", () => {
  it("shows the message, and Try again carries on in the same chat without the question", async () => {
    const screen = await open();
    screen.type("How many accounts are there?");
    await screen.send();
    await address.say({ type: "chat", id: NEW }, { type: "text", text: "There are" }, { type: "problem", message: "Claude is busy just now.", canRetry: true });
    await address.end();
    await finished();
    expect(screen.words()).toContain("Claude is busy just now.");
    await screen.press(/try again/i);
    expect(address.asked.slice(1).map(({ body }) => body)).toEqual([{ chatId: NEW, question: null }]);
  });

  it("shows the message without Try again when that wouldn't help", async () => {
    const screen = await open();
    screen.type("How many accounts are there?");
    await screen.send();
    await address.say({ type: "problem", message: "This chat is full. Please start a new one.", canRetry: false });
    await address.end();
    await finished();
    expect(screen.words()).toContain("This chat is full. Please start a new one.");
    expect(screen.labels(/try again/i)).toEqual([]);
  });

  it("says so when the connection drops before the end, and offers Try again", async () => {
    const screen = await open();
    screen.type("How many accounts are there?");
    await screen.send();
    await address.say({ type: "chat", id: NEW }, { type: "text", text: "There are" });
    address.streams.at(-1)!.error(new Error("network error"));
    await tick();
    await finished();
    expect(screen.labels(/try again/i)).toHaveLength(1);
    expect(screen.words()).not.toContain("network error");
  });
});

describe("deleting a chat", () => {
  it("asks first, then deletes it", async () => {
    const { id } = store.talked();
    const screen = await open(id);
    const confirm = await screen.startDeleting();
    expect(actions.deleteChat).not.toHaveBeenCalled();
    await confirm();
    await finished();
    expect(actions.deleteChat.mock.calls.map(([given]) => given)).toEqual([id]);
  });

  it("isn't offered for a chat someone else started", async () => {
    const mine = store.talked();
    expect((await open(mine.id)).labels(/delete/i).length).toBeGreaterThan(0);
    resetHooks();
    store.reset();
    const theirs = store.talked({ started_by: OTHER });
    expect((await open(theirs.id)).labels(/delete/i)).toEqual([]);
  });
});
