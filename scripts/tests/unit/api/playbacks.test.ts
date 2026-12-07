// Counting playbacks (src/app/api/playbacks/route.ts): the preview player
// posts here when a preview starts from its start, and the database's
// record_playback() adds one to the caller's count for today.
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/playbacks/route";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

const post = () => POST(new NextRequest("https://radia.test/api/playbacks", { method: "POST" }));

describe("POST /api/playbacks", () => {
  it("records one playback for the logged-in person and answers 204 with no body", async () => {
    const response = await post();
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(fake().callsFor("rpc:record_playback")).toHaveLength(1);
  });

  it("never passes a user id to record_playback()", async () => {
    await post();
    const calls = fake().callsFor("rpc:record_playback");
    expect(calls).toHaveLength(1);
    const args = calls[0].args[0] as Record<string, unknown> | undefined;
    expect(Object.keys(args ?? {})).toEqual([]);
  });

  it("refuses logged-out visitors with 401, without recording anything", async () => {
    signOut();
    const response = await post();
    expect(response.status).toBe(401);
    expect(fake().wasCalled("rpc:record_playback")).toBe(false);
  });

  it("logs a database failure and still answers 204", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:record_playback", { error: { code: "XX000", message: "down" } });
    const response = await post();
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(fake().wasCalled("rpc:record_playback")).toBe(true);
    expect(logged).toHaveBeenCalled();
  });
});
