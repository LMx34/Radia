// "Ask about this report": a new chat that says which report it's about
// (src/app/admin/agents/page.tsx with ?report=), and telling Claude its date
// with the first question only (src/app/api/agents/chat/route.ts).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { claude, lookUp, says, textIn } from "./pretend-claude";
import { POST } from "@/app/api/agents/chat/route";
import { resetHooks } from "../posts/hooks-kit";
import { runAfter } from "../support/next";
import { store } from "./chat-store";
import { address, browser, inLayout, openScreen } from "./chat-screen";
import { database } from "./database";
import { watchLogs } from "./logs";
import { goodWords, reports } from "./report-store";
import { brisbane, REVEAL_DATE } from "./report-world";

vi.mock("react", async (original) => (await import("../posts/hooks-kit")).withTestHooks(await original<typeof import("react")>()));
vi.mock("react/jsx-runtime", async (original) => (await import("./server-tree")).withAsyncComponents(await original<Record<string, unknown>>()));
vi.mock("react/jsx-dev-runtime", async (original) => (await import("./server-tree")).withAsyncComponents(await original<Record<string, unknown>>()));
vi.mock("react-dom", async (original) => ({ ...(await original<object>()), useFormStatus: () => ({ pending: false, data: null, method: null, action: null }) }));
vi.mock("recharts", async (original) => ({ ...(await original<object>()), ...(await import("../admin/recharts")) }));
vi.mock("next/link", async () => ({ default: (await import("../admin/draw-page")).Link }));
vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));
const actions = vi.hoisted(() => ({ syncNow: vi.fn(), deleteChat: vi.fn(), deletePlan: vi.fn(), writeReportNow: vi.fn(), markRecommendation: vi.fn() }));
vi.mock("@/features/agents/actions", () => actions);
const at = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", async () => ({ ...(await import("../admin/draw-page")).navigation, usePathname: () => "/admin/agents", useSearchParams: () => new URLSearchParams(at.search) }));

const { default: AdminAgentsPage } = await import("@/app/admin/agents/page");
const THE_DATE = /2027-01-03|\b3(rd)? Jan(uary)?( 2027)?\b/;
const QUESTION = "Why did picking hold steady?";

beforeEach(() => {
  watchLogs();
  resetHooks();
  browser.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(brisbane("2027-01-06T09:00"));
  reports.reset();
  reports.add({ reveal_date: REVEAL_DATE, words: goodWords({ headline: "The newest headline." }) });
  return () => void vi.useRealTimers();
});

// Asks as the page does, and waits for the answer to end.
async function send(body: object) {
  const response = await POST(new NextRequest("https://radia.test/api/agents/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  const lines = response.status === 200 ? await response.text() : "";
  await runAfter();
  return { status: response.status, lines };
}

describe("asking about a report", () => {
  it("tells Claude the report's date with the first question, and reads the report only when Claude asks", async () => {
    claude.replies = [lookUp("read_report", { reveal_date: REVEAL_DATE }), says("Because most people came back.")];
    expect((await send({ chatId: null, question: QUESTION, reportDate: REVEAL_DATE })).status).toBe(200);
    expect(claude.mistakes).toEqual([]);
    expect(claude.requests).toHaveLength(2);
    const [first, second] = claude.requests;
    expect(textIn(first.messages)).toContain(QUESTION);
    expect(textIn(first.messages)).toMatch(THE_DATE);
    expect(JSON.stringify([first.system, first.tools])).not.toMatch(THE_DATE);
    expect(first.raw).not.toContain("The newest headline.");
    expect(second.raw).toContain("The newest headline.");
    expect(database.callsOf("agent_read_report").map(({ args }) => args.p_reveal_date)).toEqual([REVEAL_DATE]);
  });

  it("keeps the question as it was asked, for the chat's page and its title", async () => {
    await send({ chatId: null, question: QUESTION, reportDate: REVEAL_DATE });
    const { id, title } = store.only();
    expect(textIn(claude.requests[0].messages)).toMatch(THE_DATE);
    expect(title).toBe(QUESTION);
    at.search = `chat=${id}`;
    const words = (await openScreen(await inLayout(AdminAgentsPage), { chat: id })).words();
    expect(words.slice(words.lastIndexOf(QUESTION))).toMatch(/^Why did picking hold steady\? Here you are\./);
  });

  it("isn't told in a chat that's already going, or in one about nothing in particular", async () => {
    await send({ chatId: null, question: QUESTION, reportDate: REVEAL_DATE });
    expect(textIn(claude.requests[0].messages)).toMatch(THE_DATE);
    await send({ chatId: null, question: "How many accounts are there?" });
    const going = store.chats.find(({ title }) => title === "How many accounts are there?")!;
    await send({ chatId: going.id, question: "And groups?", reportDate: REVEAL_DATE });
    expect(claude.requests).toHaveLength(3);
    for (const { messages } of claude.requests.slice(1)) expect(textIn(messages)).not.toMatch(THE_DATE);
  });

  it.each([["something that isn't a date", "last week"], ["a date that doesn't exist", "2027-02-31"], ["a number", 20270103]])("refuses %s (400)", async (_what, reportDate) => {
    expect((await send({ chatId: null, question: QUESTION, reportDate })).status).toBe(400);
    expect(claude.requests).toEqual([]);
    expect(store.chats).toEqual([]);
  });
});

describe("the new chat's page", () => {
  const open = async () => {
    at.search = `report=${REVEAL_DATE}`;
    address.reset();
    return openScreen(await inLayout(AdminAgentsPage), { report: REVEAL_DATE });
  };

  it("says which report it's about", async () => {
    const screen = await open();
    expect(screen.box().props.value ?? "").toBe("");
    expect(screen.words()).toMatch(THE_DATE);
    expect(screen.words()).toMatch(/report/i);
  });

  it("sends the report's date with the question", async () => {
    const screen = await open();
    screen.type(QUESTION);
    await screen.send();
    expect(address.asked).toEqual([{ url: "/api/agents/chat", method: "POST", body: { chatId: null, question: QUESTION, reportDate: REVEAL_DATE } }]);
  });
});
