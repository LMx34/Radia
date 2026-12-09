// Counting Spotify opens (src/app/api/spotify-opens/route.ts): a post's
// "Open in Spotify" pill posts here, and the database's record_spotify_open()
// adds one to the caller's count for today (Brisbane). Logged-in people only,
// only ever for themselves, and never which song or post was opened.
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/spotify-opens/route";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

const post = (body?: string) =>
  POST(new NextRequest("https://radia.test/api/spotify-opens", { method: "POST", ...(body === undefined ? {} : { body }) }));

describe("POST /api/spotify-opens", () => {
  it("records one Spotify open for the logged-in person and answers 204 with no body", async () => {
    const response = await post();
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(fake().callsFor("rpc:record_spotify_open")).toHaveLength(1);
  });

  it("passes record_spotify_open() no arguments at all (no user id, song or post)", async () => {
    await post();
    const calls = fake().callsFor("rpc:record_spotify_open");
    expect(calls).toHaveLength(1);
    const args = calls[0].args[0] as Record<string, unknown> | undefined;
    expect(Object.keys(args ?? {})).toEqual([]);
  });

  it("ignores anything sent in the body: still one open, with no arguments", async () => {
    const response = await post(
      JSON.stringify({ pickId: "33333333-3333-4333-8333-333333333333", userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", song: "HUMBLE." }),
    );
    expect(response.status).toBe(204);
    const calls = fake().callsFor("rpc:record_spotify_open");
    expect(calls).toHaveLength(1);
    const args = calls[0].args[0] as Record<string, unknown> | undefined;
    expect(Object.keys(args ?? {})).toEqual([]);
  });

  it("records a Spotify open, never a playback or a post listen", async () => {
    await post(JSON.stringify({ pickId: "33333333-3333-4333-8333-333333333333" }));
    expect(fake().callsFor("rpc:record_spotify_open")).toHaveLength(1);
    expect(fake().wasCalled("rpc:record_playback")).toBe(false);
    expect(fake().wasCalled("rpc:record_post_listen")).toBe(false);
  });

  it("refuses logged-out visitors with 401, without recording anything", async () => {
    signOut();
    const response = await post();
    expect(response.status).toBe(401);
    expect(fake().wasCalled("rpc:record_spotify_open")).toBe(false);
    expect(fake().calls.filter((call) => call.key.startsWith("rpc:") || call.key.startsWith("table:"))).toEqual([]);
  });

  it("logs a database failure and still answers 204 with no body", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:record_spotify_open", { error: { code: "XX000", message: "down" } });
    const response = await post();
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(fake().wasCalled("rpc:record_spotify_open")).toBe(true);
    expect(logged).toHaveBeenCalled();
  });
});
