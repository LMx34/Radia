// Where the agent is real, where it gives a made-up "Test reply", and where
// it says it isn't set up yet (claudeMode in src/features/agents/claude.ts).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { claude, KEY } from "./pretend-claude";
import { ask, callsTo, ending, problem, store, written } from "./chat-store";
import { claudeMode } from "@/features/agents/claude";
import { watchLogs } from "./logs";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

// VERCEL_ENV is "production" on the live site, "preview" on a preview, and
// "development" or nothing on someone's own computer.
const at = (place: string | undefined, key: string | undefined) => {
  vi.stubEnv("VERCEL_ENV", place);
  vi.stubEnv("ANTHROPIC_API_KEY", key);
};

beforeEach(() => {
  watchLogs();
  store.reset();
});

it.each([
  ["a preview with a key", "preview", KEY, "test"],
  ["a preview without one", "preview", undefined, "test"],
  ["the live site with a key", "production", KEY, "real"],
  ["the live site without one", "production", undefined, "off"],
  ["the live site with an empty one", "production", "", "off"],
  ["someone's computer with a key", undefined, KEY, "real"],
  ["someone's computer without one", undefined, undefined, "test"],
  ["someone's computer with an empty one", "development", "", "test"],
] as const)("on %s", (_where, place, key, mode) => {
  at(place, key);
  expect(claudeMode()).toBe(mode);
});

describe.each([
  ["on a preview, even with a key", "preview", KEY],
  ["on someone's computer without a key", undefined, undefined],
] as const)("%s", (_where, place, key) => {
  it("gives a reply marked as a test, saved like a real one, without Claude or the spending", async () => {
    at(place, key);
    const events = await ask("How many accounts are there?");
    expect(events[0]).toEqual({ type: "chat", id: store.only().id });
    expect(written(events)).toContain("Test reply");
    expect(ending(events)).toEqual({ type: "done", cents: 0 });
    const chat = store.only();
    expect(JSON.stringify(chat.messages[0].content)).toContain("How many accounts are there?");
    expect(chat.messages.at(-1)?.role).toBe("assistant");
    expect(JSON.stringify(chat.messages.at(-1)?.content)).toContain("Test reply");
    store.expectWhole(chat);
    expect(chat.answer).toBeNull();
    expect(claude.requests).toEqual([]);
    expect([...callsTo("agent_set_aside"), ...callsTo("agent_settle")]).toEqual([]);
  });
});

it("says it isn't set up yet on the live site without a key, and calls nothing", async () => {
  at("production", undefined);
  const { message } = problem(await ask("How many accounts are there?"));
  expect(message).toMatch(/set up/i);
  expect(claude.requests).toEqual([]);
  expect(callsTo("agent_set_aside")).toEqual([]);
});
