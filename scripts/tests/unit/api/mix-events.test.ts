// Recording Midweek Mix events (src/app/api/mix-events/route.ts): the mix
// pop-out and player post {"kind":"open","promptId":…},
// {"kind":"listen","answerId":…} or {"kind":"spotify","answerId":…} here, and
// the route calls the matching database function for the logged-in caller
// (record_mix_open, record_mix_listen, record_mix_spotify_open), answering 204
// even when the database refuses or fails (which is logged). Logged out: 401.
// A missing or unknown kind, or an id that isn't a UUID: 400. Either way,
// nothing is recorded.
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/mix-events/route";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

const PROMPT_ID = "5b0c6a3e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const ANSWER_ID = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const RECORDERS = ["rpc:record_mix_open", "rpc:record_mix_listen", "rpc:record_mix_spotify_open"];

// The browser's keepalive fetch sends the JSON as plain text.
const post = (body?: string) =>
  POST(
    new NextRequest("https://radia.test/api/mix-events", {
      method: "POST",
      ...(body === undefined ? {} : { body }),
    }),
  );

// Every database call the route made (tables and functions).
const databaseCalls = () => fake().calls.filter((call) => call.key.startsWith("rpc:") || call.key.startsWith("table:"));

const KINDS = [
  ["open", { kind: "open", promptId: PROMPT_ID }, "rpc:record_mix_open", { p_prompt_id: PROMPT_ID }],
  ["listen", { kind: "listen", answerId: ANSWER_ID }, "rpc:record_mix_listen", { p_answer_id: ANSWER_ID }],
  ["spotify", { kind: "spotify", answerId: ANSWER_ID }, "rpc:record_mix_spotify_open", { p_answer_id: ANSWER_ID }],
] as const;

describe.each(KINDS)("POST /api/mix-events with kind %s", (_kind, body, rpc, args) => {
  it("calls the matching database function once, with the id, and answers 204 with no body", async () => {
    const response = await post(JSON.stringify(body));
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    const calls = fake().callsFor(rpc);
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0]).toEqual(args);
  });

  it("calls none of the other recorders, nor the playback or Spotify opens counters", async () => {
    await post(JSON.stringify(body));
    expect(databaseCalls().map((call) => call.key)).toEqual([rpc]);
  });

  it("never passes a user id: the database acts for the caller", async () => {
    await post(JSON.stringify({ ...body, userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }));
    const calls = fake().callsFor(rpc);
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0]).toEqual(args);
  });

  it("logs a database failure and still answers 204 with no body", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer(rpc, { error: { code: "XX000", message: "down" } });
    const response = await post(JSON.stringify(body));
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(fake().callsFor(rpc)).toHaveLength(1);
    expect(logged).toHaveBeenCalled();
  });

  it("answers 204 when the database refuses (42501)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer(rpc, { error: { code: "42501", message: "not allowed" } });
    const response = await post(JSON.stringify(body));
    expect(response.status).toBe(204);
    expect(fake().callsFor(rpc)).toHaveLength(1);
  });

  it("refuses logged-out visitors with 401, without recording anything", async () => {
    signOut();
    const response = await post(JSON.stringify(body));
    expect(response.status).toBe(401);
    expect(databaseCalls()).toEqual([]);
  });
});

describe("POST /api/mix-events with a bad body", () => {
  const BAD: [string, string | undefined][] = [
    ["no body at all", undefined],
    ["an empty body", ""],
    ["a body that isn't JSON", "open please"],
    ["JSON that isn't an object", JSON.stringify(["open", PROMPT_ID])],
    ["no kind", JSON.stringify({ promptId: PROMPT_ID })],
    ["an unknown kind", JSON.stringify({ kind: "view", answerId: ANSWER_ID })],
    ["a kind that isn't a string", JSON.stringify({ kind: 1, answerId: ANSWER_ID })],
    ["an open with no promptId", JSON.stringify({ kind: "open" })],
    ["an open whose promptId isn't a UUID", JSON.stringify({ kind: "open", promptId: "not-a-uuid" })],
    ["an open with an answerId instead of a promptId", JSON.stringify({ kind: "open", answerId: ANSWER_ID })],
    ["a listen with no answerId", JSON.stringify({ kind: "listen" })],
    ["a listen whose answerId isn't a UUID", JSON.stringify({ kind: "listen", answerId: "123" })],
    ["a listen with a promptId instead of an answerId", JSON.stringify({ kind: "listen", promptId: PROMPT_ID })],
    ["a Spotify tap whose answerId isn't a UUID", JSON.stringify({ kind: "spotify", answerId: `${ANSWER_ID}x` })],
    ["a Spotify tap whose answerId is a number", JSON.stringify({ kind: "spotify", answerId: 42 })],
  ];

  it.each(BAD)("answers 400 for %s, recording nothing", async (_label, body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(databaseCalls()).toEqual([]);
    for (const recorder of RECORDERS) expect(fake().wasCalled(recorder)).toBe(false);
  });
});
