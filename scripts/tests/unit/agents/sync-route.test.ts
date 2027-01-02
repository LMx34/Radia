// The address the database's timer calls to sync the pull requests
// (src/app/api/agents/sync/route.ts). It has no login, so the timer's password
// is all that protects it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";
import { fake } from "../support/fake-supabase";

const sync = vi.hoisted(() => ({ syncPullRequests: vi.fn() }));
vi.mock("@/features/agents/sync", () => sync);
// Nobody is logged in.
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getClaims: async () => ({ data: null, error: null }) } }),
}));

const ADDRESS = "https://radia.test/api/agents/sync";
const SECRET = "the-cron-secret";
const KEYS = { vapid_public_key: "p", vapid_private_key: "k", cron_secret: SECRET };

async function call(authorization: string | null = `Bearer ${SECRET}`) {
  const { POST } = await import("@/app/api/agents/sync/route");
  const headers: Record<string, string> = authorization === null ? {} : { authorization };
  return POST(new NextRequest(ADDRESS, { method: "POST", headers }));
}

beforeEach(() => {
  vi.resetModules(); // the app keeps the password once it has read it
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake().answer("rpc:notification_keys", { data: [KEYS] });
  sync.syncPullRequests.mockResolvedValue({ ok: true, saved: 3, removed: 1 });
});

describe("the sync's address", () => {
  it.each([
    ["no password", null],
    ["a wrong one", "Bearer guess"],
    ["one without “Bearer”", SECRET],
    ["all but its last letter", `Bearer ${SECRET.slice(0, -1)}`],
  ])("refuses with %s, and doesn't sync", async (_name, authorization) => {
    expect((await call(authorization)).status).toBe(401);
    expect(sync.syncPullRequests).not.toHaveBeenCalled();
  });

  it("refuses everyone while there's no password set up", async () => {
    fake().answer("rpc:notification_keys", { data: [] });
    expect((await call()).status).toBe(401);
    expect((await call("Bearer undefined")).status).toBe(401);
    expect(sync.syncPullRequests).not.toHaveBeenCalled();
  });

  it("syncs with the timer's password, and gives the result", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, saved: 3, removed: 1 });
    expect(sync.syncPullRequests).toHaveBeenCalledTimes(1);
  });

  it("answers 500 when the sync fails", async () => {
    sync.syncPullRequests.mockResolvedValue({ ok: false });
    expect((await call()).status).toBe(500);
  });

  it("can be reached without a login, and nothing beside it can", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://test.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    expect((await updateSession(new NextRequest(ADDRESS, { method: "POST" }))).status).toBe(200);
    expect((await updateSession(new NextRequest(`${ADDRESS}-other`, { method: "POST" }))).status).toBe(401);
  });
});
