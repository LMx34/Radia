// The agent's fifth tool, save_plan (src/features/agents/tools.ts): saving a
// feature plan, or replacing one from the same chat.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runAgentTool } from "@/features/agents/tools";
import { signOut } from "../support/user";
import { ME, OTHER, store } from "./chat-store";
import { database } from "./database";
import { watchLogs } from "./logs";
import { planInput } from "./tools-kit";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

const PLAN = { title: "A tape deck", plan: "## Goal\nAdd a tape deck to the stereo." };
const TITLE = { ...PLAN, title: "t".repeat(100) };
const LONG = { ...PLAN, plan: "p".repeat(20_000) };

let chatId: string;
const save = (plan: Parameters<typeof planInput>[0], context: { chatId: string; askedBy: string } | undefined = { chatId, askedBy: ME }) => runAgentTool("save_plan", planInput(plan), context);
const refused = { ok: false, content: expect.stringMatching(/\S/) };

beforeEach(() => {
  watchLogs();
  store.reset();
  chatId = store.chat().id;
});

it("saves the plan for whoever asked, with its chat, and gives its ID", async () => {
  const answer = await save(PLAN, { chatId, askedBy: OTHER });
  expect(store.plans).toEqual([expect.objectContaining({ ...PLAN, chat_id: chatId, asked_by: OTHER })]);
  expect(answer).toEqual({ ok: true, content: expect.stringContaining(store.plans[0].id) });
});

it("replaces a plan from the same chat, given its ID", async () => {
  const { id } = store.plan({ chat_id: chatId });
  expect(await save({ ...PLAN, id })).toMatchObject({ ok: true });
  expect(store.plans).toEqual([expect.objectContaining({ ...PLAN, id })]);
});

it("can't replace one from another chat, and says so", async () => {
  const other = store.plan({ chat_id: store.chat().id });
  const before = { ...other };
  const asked = planInput({ ...PLAN, id: other.id });
  expect(await runAgentTool("save_plan", asked, { chatId, askedBy: ME })).toEqual(refused);
  expect(database.callsOf("agent_save_plan")).toHaveLength(1);
  expect(store.plans).toEqual([before]);
});

describe("the lengths", () => {
  it("can be 100 characters for the title and 20,000 for the plan", async () => {
    expect(await save(TITLE)).toMatchObject({ ok: true });
    expect(await save(LONG)).toMatchObject({ ok: true });
    expect(store.plans.map(({ title, plan }) => [title.length, plan.length])).toEqual([[100, PLAN.plan.length], [PLAN.title.length, 20_000]]);
  });

  it("are refused when longer, with nothing saved", async () => {
    expect(await save(PLAN)).toMatchObject({ ok: true });
    for (const plan of [{ ...TITLE, title: `${TITLE.title}t` }, { ...LONG, plan: `${LONG.plan}p` }]) expect(await save(plan)).toEqual(refused);
    expect(store.plans).toHaveLength(1);
  });
});

it("is refused outside a chat, and for anyone who isn't an admin", async () => {
  expect(await save(PLAN)).toMatchObject({ ok: true });
  expect(await runAgentTool("save_plan", planInput(PLAN))).toEqual(refused);
  database.notAnAdmin();
  expect(await save(PLAN)).toEqual(refused);
  signOut();
  expect(await save(PLAN)).toEqual(refused);
  expect(store.plans).toHaveLength(1);
});

it("gives an error when it couldn't be saved", async () => {
  database.fail("agent_save_plan", { code: "57014", message: "Too slow" });
  expect(await save(PLAN)).toEqual(refused);
  expect(database.callsOf("agent_save_plan")).toHaveLength(1);
});
