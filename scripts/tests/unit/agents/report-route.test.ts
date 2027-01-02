// The address the database's timer calls to write the weekly report
// (src/app/api/agents/report/route.ts). It has no login, so the timer's
// password is all that protects it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";
import { fake } from "../support/fake-supabase";

const write = vi.hoisted(() => ({ writeReport: vi.fn() }));
vi.mock("@/features/agents/reports/write", () => write);
// Nobody is logged in.
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getClaims: async () => ({ data: null, error: null }) } }),
}));

const ADDRESS = "https://radia.test/api/agents/report";
const SECRET = "the-cron-secret";
const KEYS = { vapid_public_key: "p", vapid_private_key: "k", cron_secret: SECRET };
const PUBLISHED = { state: "published", revealDate: "2027-01-03" };

async function call(authorization: string | null = `Bearer ${SECRET}`) {
  const { POST } = await import("@/app/api/agents/report/route");
  const headers: Record<string, string> = authorization === null ? {} : { authorization };
  return POST(new NextRequest(ADDRESS, { method: "POST", headers }));
}

beforeEach(() => {
  vi.resetModules(); // the app keeps the password once it has read it
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake().answer("rpc:notification_keys", { data: [KEYS] });
  write.writeReport.mockResolvedValue(PUBLISHED);
});

describe("the report's address", () => {
  it.each([
    ["no password", null],
    ["a wrong one", "Bearer guess"],
    ["one without “Bearer”", SECRET],
    ["all but its last letter", `Bearer ${SECRET.slice(0, -1)}`],
  ])("refuses with %s, and writes nothing", async (_name, authorization) => {
    expect((await call(authorization)).status).toBe(401);
    expect(write.writeReport).not.toHaveBeenCalled();
  });

  it("refuses everyone while there's no password set up", async () => {
    fake().answer("rpc:notification_keys", { data: [] });
    expect((await call()).status).toBe(401);
    expect((await call("Bearer undefined")).status).toBe(401);
    expect(write.writeReport).not.toHaveBeenCalled();
  });

  it("writes with the timer's password, as of now, and gives the result", async () => {
    const before = Date.now();
    const response = await call();
    expect(await response.json()).toEqual(PUBLISHED);
    expect(response.status).toBe(200);
    expect(write.writeReport).toHaveBeenCalledTimes(1);
    const [{ now, again }] = write.writeReport.mock.calls[0];
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
    expect(again ?? false, "the timer leaves a failed report alone").toBe(false);
  });

  it("can be reached without a login, and nothing beside it can", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://test.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    expect((await updateSession(new NextRequest(ADDRESS, { method: "POST" }))).status).toBe(200);
    expect((await updateSession(new NextRequest(`${ADDRESS}-other`, { method: "POST" }))).status).toBe(401);
  });
});
