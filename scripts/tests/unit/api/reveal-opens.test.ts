// Recording that someone opened a reveal (src/app/api/reveal-opens/route.ts):
// the Feed posts {"revealAt": <ms>} here and the route calls the database's
// record_reveal_open for the logged-in caller, answering 204 even when the
// database fails (which is logged). Logged out: 401. A body that isn't a
// whole number of milliseconds, or isn't a valid date: 400.
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/reveal-opens/route";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

const REVEAL = "2026-12-20T03:00:00.000Z";
const BODY = JSON.stringify({ revealAt: Date.parse(REVEAL) });

// The browser's keepalive fetch sends the JSON as plain text.
const post = (body?: string) =>
  POST(new NextRequest("https://radia.test/api/reveal-opens", { method: "POST", ...(body === undefined ? {} : { body }) }));

const databaseCalls = () => fake().calls.filter((call) => call.key.startsWith("rpc:") || call.key.startsWith("table:"));

describe("POST /api/reveal-opens", () => {
  it("calls record_reveal_open once with the reveal's time, and answers 204 with no body", async () => {
    const response = await post(BODY);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(databaseCalls().map((call) => [call.key, call.args[0]])).toEqual([["rpc:record_reveal_open", { p_reveal_at: REVEAL }]]);
  });

  it("logs a database failure and still answers 204", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:record_reveal_open", { error: { code: "XX000", message: "down" } });
    const response = await post(BODY);
    expect(fake().callsFor("rpc:record_reveal_open")).toHaveLength(1);
    expect(logged).toHaveBeenCalled();
    expect(response.status).toBe(204);
  });

  it("refuses logged-out visitors with 401, recording nothing", async () => {
    signOut();
    const response = await post(BODY);
    expect(response.status).toBe(401);
    expect(databaseCalls()).toEqual([]);
  });

  it.each([
    ["no body at all", undefined],
    ["an empty body", ""],
    ["a body that isn't JSON", "opened"],
    ["JSON null", "null"],
    ["a bare number", String(Date.parse(REVEAL))],
    ["a list", JSON.stringify([Date.parse(REVEAL)])],
    ["no revealAt", "{}"],
    ["a revealAt that's null", JSON.stringify({ revealAt: null })],
    ["a revealAt that's a date in words", JSON.stringify({ revealAt: REVEAL })],
    ["a revealAt that's a number in quotes", JSON.stringify({ revealAt: String(Date.parse(REVEAL)) })],
    ["a revealAt that isn't a whole number", JSON.stringify({ revealAt: Date.parse(REVEAL) + 0.5 })],
    ["a whole number too large to be a date", JSON.stringify({ revealAt: 8_640_000_000_000_001 })],
  ])("answers 400 for %s, recording nothing", async (_what, body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(databaseCalls()).toEqual([]);
  });
});
