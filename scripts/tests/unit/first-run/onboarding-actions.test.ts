// Loading and saving onboarding's progress on the account (loadOnboarding and
// saveOnboarding in src/features/first-run/actions.ts). Both are called from
// the browser, so they accept anything and never throw.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadOnboarding, saveOnboarding } from "@/features/first-run/actions";
import { fake } from "../support/fake-supabase";
import { signOut, testUser } from "../support/user";

const NEW = "2027-01-01T01:55:00+00:00";
const OLD = "2026-12-20T01:00:00+00:00";
const DOWN = { code: "XX000", message: "down" };

function account({ createdAt = NEW, preferences = {}, pick = false }: { createdAt?: string; preferences?: unknown; pick?: boolean } = {}) {
  fake().answer("table:profiles", { data: { created_at: createdAt } });
  fake().answer("rpc:my_preferences", { data: preferences });
  fake().answer("table:picks", pick ? { data: { id: "p1" }, count: 1 } : { data: null, count: 0 });
}

const sent = () => fake().callsFor("rpc:set_my_preference").filter((call) => call.method === "rpc").map((call) => call.args[0]);

function everythingThrows() {
  const broken = () => {
    throw new Error("No connection");
  };
  vi.spyOn(fake().client, "from").mockImplementation(broken);
  vi.spyOn(fake().client, "rpc").mockImplementation(broken);
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2027-01-01T02:00:00Z"), toFake: ["Date"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

describe("loadOnboarding", () => {
  it("gives a new account the walkthrough, with the upcoming reveal's label", async () => {
    account();
    expect(await loadOnboarding()).toEqual({
      step: "walkthrough",
      hasPick: false,
      revealLabel: expect.stringMatching(/^Sunday 3 January\b.*\b1pm\b/),
    });
  });

  it("says when they already have a pick for the upcoming reveal", async () => {
    account({ pick: true });
    expect(await loadOnboarding()).toMatchObject({ step: "walkthrough", hasPick: true });
  });

  it("carries on from the account's progress", async () => {
    account({ preferences: { onboarding: "first-song", theme: "dark" } });
    expect(await loadOnboarding()).toMatchObject({ step: "first-song", hasPick: false });
    account({ preferences: { onboarding: "first-song" }, pick: true });
    expect(await loadOnboarding()).toMatchObject({ step: "done", hasPick: true });
    account({ preferences: { onboarding: "done" } });
    expect(await loadOnboarding()).toMatchObject({ step: "done" });
    account({ preferences: { onboarding: "nonsense" } });
    expect(await loadOnboarding()).toMatchObject({ step: "walkthrough" });
  });

  it("is done for an account from before 2027", async () => {
    account({ createdAt: OLD });
    expect(await loadOnboarding()).toMatchObject({ step: "done" });
  });

  it("reads only the caller's own account, and their own pick for the upcoming reveal", async () => {
    account();
    expect(await loadOnboarding()).toMatchObject({ step: "walkthrough" });
    const filters = (table: string) => fake().callsFor(table).filter((call) => call.method === "eq").map((call) => call.args);
    expect(filters("table:profiles")).toEqual([["id", testUser.id]]);
    expect(filters("table:picks")).toHaveLength(2);
    expect(filters("table:picks")).toEqual(
      expect.arrayContaining([
        ["user_id", testUser.id],
        ["reveal_at", "2027-01-03T03:00:00.000Z"],
      ]),
    );
  });

  it("doesn't know about the pick when it can't be checked, and leaves the question out", async () => {
    account();
    fake().answer("table:picks", { error: DOWN });
    expect(await loadOnboarding()).toMatchObject({ step: "walkthrough", hasPick: null });
    fake().answer("rpc:my_preferences", { data: { onboarding: "first-song" } });
    expect(await loadOnboarding()).toMatchObject({ step: "done", hasPick: null });
  });

  it("is done when logged out, reading nothing", async () => {
    account();
    signOut();
    expect(await loadOnboarding()).toMatchObject({ step: "done" });
    expect(fake().calls).toEqual([]);
  });

  it("is done when the account can't be loaded", async () => {
    account();
    fake().answer("table:profiles", { error: DOWN });
    expect(await loadOnboarding()).toMatchObject({ step: "done" });
    fake().answer("table:profiles", { data: null });
    expect(await loadOnboarding()).toMatchObject({ step: "done" });
  });

  it("is done when the preferences can't be loaded, even for a new account", async () => {
    account();
    fake().answer("rpc:my_preferences", { error: DOWN });
    expect(await loadOnboarding()).toMatchObject({ step: "done" });
  });

  it("is done rather than throwing when the database can't be reached", async () => {
    account();
    everythingThrows();
    expect(await loadOnboarding().catch(() => "threw")).toMatchObject({ step: "done" });
  });
});

describe("saveOnboarding", () => {
  it("saves first-song, changing only the onboarding preference", async () => {
    account({ preferences: { theme: "dark", notificationsAnswer: "later" } });
    expect(await saveOnboarding("first-song")).toEqual({ saved: true });
    expect(sent()).toEqual([{ key: "onboarding", value: "first-song" }]);
  });

  it("saves done, from the start or after first-song", async () => {
    for (const preferences of [{}, { onboarding: "first-song" }]) {
      account({ preferences });
      expect(await saveOnboarding("done")).toEqual({ saved: true });
      expect(sent().at(-1)).toEqual({ key: "onboarding", value: "done" });
    }
  });

  it("never replaces done with first-song", async () => {
    account({ preferences: { onboarding: "done" } });
    expect(await saveOnboarding("first-song")).toEqual({ saved: false });
    expect(sent()).toEqual([]);
  });

  it("doesn't save first-song when it can't check for done", async () => {
    account();
    fake().answer("rpc:my_preferences", { error: DOWN });
    expect(await saveOnboarding("first-song")).toEqual({ saved: false });
    expect(sent()).toEqual([]);
  });

  it("refuses anything but first-song and done", async () => {
    account();
    for (const odd of ["walkthrough", "Done", "first song", "", undefined, null, true, 1, ["done"], { onboarding: "done" }]) {
      expect(await saveOnboarding(odd), JSON.stringify(odd)).toEqual({ saved: false });
    }
    expect(sent()).toEqual([]);
  });

  it("saves nothing when logged out", async () => {
    signOut();
    expect(await saveOnboarding("done")).toEqual({ saved: false });
    expect(await saveOnboarding("first-song")).toEqual({ saved: false });
    expect(sent()).toEqual([]);
  });

  it("says it wasn't saved, without throwing, when saving fails", async () => {
    account();
    fake().answer("rpc:set_my_preference", { error: DOWN });
    expect(await saveOnboarding("done")).toEqual({ saved: false });
    expect(await saveOnboarding("first-song")).toEqual({ saved: false });
    everythingThrows();
    expect(await saveOnboarding("done").catch(() => "threw")).toEqual({ saved: false });
    expect(await saveOnboarding("first-song").catch(() => "threw")).toEqual({ saved: false });
  });
});
