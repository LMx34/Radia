// Recording a listen (src/app/api/playbacks/route.ts): a fresh play of a
// post's preview posts {"pickId": "<id>"} here. The route still records the
// playback for the admin centre (record_playback) as before, and when the
// pickId is a UUID it also calls record_post_listen with it. Any other body
// only records the playback. A logged-in caller always gets 204, even if a
// call fails (failures are only logged on the server).
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/playbacks/route";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

const PICK_ID = "33333333-3333-4333-8333-333333333333";

// With contentType null the body goes as bytes, so no content-type header is
// set at all (a string body would get text/plain automatically).
const post = (body?: string, contentType: string | null = "application/json") => {
  const request = new NextRequest("https://radia.test/api/playbacks", {
    method: "POST",
    ...(body === undefined ? {} : { body: contentType === null ? new TextEncoder().encode(body) : body }),
    ...(contentType && body !== undefined ? { headers: { "content-type": contentType } } : {}),
  });
  if (body !== undefined && contentType === null && request.headers.has("content-type")) {
    throw new Error("Test set-up: the request unexpectedly has a content-type header.");
  }
  return POST(request);
};

const withPick = (pickId: unknown = PICK_ID) => JSON.stringify({ pickId });

describe("POST /api/playbacks with a post's pick ID", () => {
  it("records the playback and a listen for that pick, and answers 204 with no body", async () => {
    const response = await post(withPick());
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(fake().callsFor("rpc:record_playback")).toHaveLength(1);
    const listens = fake().callsFor("rpc:record_post_listen");
    expect(listens).toHaveLength(1);
    expect(listens[0].args[0]).toEqual({ pick_id: PICK_ID });
  });

  it("still calls record_playback() with no user id", async () => {
    await post(withPick());
    const calls = fake().callsFor("rpc:record_playback");
    expect(calls).toHaveLength(1);
    const args = calls[0].args[0] as Record<string, unknown> | undefined;
    expect(Object.keys(args ?? {})).toEqual([]);
    expect(fake().callsFor("rpc:record_post_listen")).toHaveLength(1);
  });

  it.each([
    ["text/plain", "text/plain;charset=UTF-8"],
    ["no content-type header", null],
  ])("reads the body as JSON whatever its content-type says: records the listen with %s", async (_kind, contentType) => {
    const response = await post(withPick(), contentType);
    expect(response.status).toBe(204);
    expect(fake().callsFor("rpc:record_playback")).toHaveLength(1);
    const listens = fake().callsFor("rpc:record_post_listen");
    expect(listens).toHaveLength(1);
    expect(listens[0].args[0]).toEqual({ pick_id: PICK_ID });
  });

  it("records only the playback for a body that isn't JSON, whatever its content-type", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await post("{pickId:", "text/plain;charset=UTF-8");
    await post("{pickId:", null);
    expect(fake().callsFor("rpc:record_playback")).toHaveLength(2);
    expect(fake().wasCalled("rpc:record_post_listen")).toBe(false);

    await post(withPick(), null);
    expect(fake().callsFor("rpc:record_playback")).toHaveLength(3);
    expect(fake().callsFor("rpc:record_post_listen")).toHaveLength(1);
  });

  it("records a listen each time it's asked (the database counts each person once)", async () => {
    await post(withPick());
    await post(withPick());
    expect(fake().callsFor("rpc:record_playback")).toHaveLength(2);
    expect(fake().callsFor("rpc:record_post_listen")).toHaveLength(2);
  });
});

// Each of these only records the playback. A post with a good pickId comes
// after it, to show the listen is recorded only for that one.
const onlyPlayback: [string, string | undefined][] = [
  ["no body at all", undefined],
  ["an empty body", ""],
  ["a body that isn't JSON", "{pickId:"],
  ["JSON null", "null"],
  ["a JSON list", JSON.stringify([PICK_ID])],
  ["a bare JSON string", JSON.stringify(PICK_ID)],
  ["an empty JSON object", "{}"],
  ["the ID under another name", JSON.stringify({ pick_id: PICK_ID })],
  ["an empty pickId", withPick("")],
  ["a pickId that isn't a UUID", withPick("not-a-uuid")],
  ["a pickId one character short of a UUID", withPick(PICK_ID.slice(0, -1))],
  ["a UUID with more after it", withPick(`${PICK_ID} or 1=1`)],
  ["a pickId that's a number", withPick(123)],
  ["a pickId that's null", withPick(null)],
  ["a pickId that's a list", withPick([PICK_ID])],
];

describe("POST /api/playbacks with no usable pick ID", () => {
  it.each(onlyPlayback)("records only the playback for %s", async (_kind, body) => {
    const response = await post(body);
    expect(response.status).toBe(204);
    expect(fake().callsFor("rpc:record_playback")).toHaveLength(1);
    expect(fake().wasCalled("rpc:record_post_listen")).toBe(false);

    const good = await post(withPick());
    expect(good.status).toBe(204);
    expect(fake().callsFor("rpc:record_playback")).toHaveLength(2);
    const listens = fake().callsFor("rpc:record_post_listen");
    expect(listens).toHaveLength(1);
    expect(listens[0].args[0]).toEqual({ pick_id: PICK_ID });
  });
});

describe("POST /api/playbacks failures with a pick ID", () => {
  it("refuses logged-out visitors with 401, recording neither a playback nor a listen", async () => {
    await post(withPick());
    expect(fake().callsFor("rpc:record_post_listen")).toHaveLength(1);

    signOut();
    const response = await post(withPick());
    expect(response.status).toBe(401);
    expect(fake().callsFor("rpc:record_playback")).toHaveLength(1);
    expect(fake().callsFor("rpc:record_post_listen")).toHaveLength(1);
  });

  it("logs a failure to record the listen and still answers 204, with the playback recorded", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:record_post_listen", { error: { code: "XX000", message: "down" } });
    const response = await post(withPick());
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(fake().callsFor("rpc:record_playback")).toHaveLength(1);
    expect(fake().wasCalled("rpc:record_post_listen")).toBe(true);
    expect(logged).toHaveBeenCalled();
  });

  it("still records the listen when recording the playback fails, and answers 204", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:record_playback", { error: { code: "XX000", message: "down" } });
    const response = await post(withPick());
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(fake().callsFor("rpc:record_post_listen")).toHaveLength(1);
    expect(logged).toHaveBeenCalled();
  });

  it("answers 204 when both calls fail", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:record_playback", { error: { code: "XX000", message: "down" } });
    fake().answer("rpc:record_post_listen", { error: { code: "XX000", message: "down" } });
    const response = await post(withPick());
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(fake().wasCalled("rpc:record_post_listen")).toBe(true);
  });
});
