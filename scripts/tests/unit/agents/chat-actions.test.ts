// Deleting a chat or a plan (src/features/agents/actions.ts): for admins,
// checked first, and then only their own, which the database decides.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteChat, deletePlan } from "@/features/agents/actions";
import { signOut } from "../support/user";
import { ME, OTHER, store } from "./chat-store";
import { database } from "./database";
import { watchLogs } from "./logs";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

beforeEach(() => {
  watchLogs();
  store.reset();
});

describe.each([
  ["a chat", deleteChat, "agent_delete_chat", "p_chat_id", () => store.chats, (by: string) => store.chat({ started_by: by })],
  ["a plan", deletePlan, "agent_delete_plan", "p_plan_id", () => store.plans, (by: string) => store.plan({ asked_by: by })],
] as const)("deleting %s", (_what, remove, name, argument, kept, make) => {
  it("deletes your own, as you", async () => {
    const { id } = make(ME);
    expect(await remove(id)).toEqual({});
    expect(database.callsOf(name)).toEqual([{ name, args: { [argument]: id }, by: "user" }]);
    expect(kept()).toEqual([]);
  });

  it("says it couldn't when it's someone else's, or the database fails", async () => {
    const { id } = make(OTHER);
    expect(await remove(id)).toEqual({ error: expect.stringMatching(/\S/) });
    expect(kept()).toHaveLength(1);
    database.fail(name, { code: "57014", message: "raw-database-words" });
    const { error } = await remove(id);
    expect(error).toMatch(/\S/);
    expect(error).not.toContain("raw-database-words");
  });

  it("is refused before anything else for someone who isn't an admin, or is logged out", async () => {
    const { id } = make(ME);
    const outcome = () => remove(id).catch((thrown: unknown) => thrown);
    database.notAnAdmin();
    expect(await outcome()).toHaveProperty("message", "notFound");
    signOut();
    expect(await outcome()).toMatchObject({ url: "/login" });
    expect(database.callsOf(name)).toEqual([]);
    expect(kept()).toHaveLength(1);
  });
});
