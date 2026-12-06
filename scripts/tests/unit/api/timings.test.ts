// Storing the browser's timings (src/app/api/timings/route.ts). The body is
// checked with parseTimingBatch, then stored with the database's
// record_timings(), always for the logged-in person.
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import * as route from "@/app/api/timings/route";
import { fake } from "../support/fake-supabase";
import { signOut } from "../support/user";

const post = (body: string) =>
  route.POST(
    new NextRequest("https://radia.test/api/timings", {
      method: "POST",
      body,
      headers: { "Content-Type": "application/json" },
    }),
  );
const HTTP_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

const GOOD_BODY = JSON.stringify({
  events: [
    { kind: "page-lcp", ms: 1834.6, ok: true, detail: "feed" },
    { kind: "song-search", ms: 412, ok: false },
  ],
});
const PARSED = [
  { kind: "page-lcp", ms: 1835, ok: true, detail: "feed" },
  { kind: "song-search", ms: 412, ok: false, detail: null },
];

describe("POST /api/timings", () => {
  it("stores the checked events with record_timings and answers 204 with no body", async () => {
    fake().answer("rpc:record_timings", { data: 2 });
    const response = await post(GOOD_BODY);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(fake().callsFor("rpc:record_timings")).toHaveLength(1);
    expect(fake().argsOf("rpc:record_timings", "rpc")).toEqual([{ p_events: PARSED }]);
  });

  it("takes a body sent by sendBeacon (text/plain)", async () => {
    const response = await route.POST(
      new NextRequest("https://radia.test/api/timings", {
        method: "POST",
        body: GOOD_BODY,
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
      }),
    );
    expect(response.status).toBe(204);
    expect(fake().argsOf("rpc:record_timings", "rpc")).toEqual([{ p_events: PARSED }]);
  });

  it("refuses logged-out visitors with 401, without calling anything", async () => {
    signOut();
    const response = await post(GOOD_BODY);
    expect(response.status).toBe(401);
    expect(fake().wasCalled("rpc:record_timings")).toBe(false);
  });

  it("answers 400 to a body that isn't JSON, without calling anything", async () => {
    for (const body of ["", "not json", "{\"events\": ["]) {
      const response = await post(body);
      expect(response.status, body).toBe(400);
    }
    expect(fake().wasCalled("rpc:record_timings")).toBe(false);
  });

  it("answers 400 to a batch parseTimingBatch refuses, without calling anything", async () => {
    const bad = [
      { events: [] },
      { events: [{ kind: "page-cls", ms: 10, ok: true }] },
      { events: [{ kind: "page-lcp", ms: 10, ok: true }, { kind: "page-lcp", ms: -1, ok: true }] },
      [{ kind: "page-lcp", ms: 10, ok: true }],
      null,
    ];
    for (const body of bad) {
      const response = await post(JSON.stringify(body));
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
    expect(fake().wasCalled("rpc:record_timings")).toBe(false);
  });

  it("logs a database failure and still answers 204", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    fake().answer("rpc:record_timings", { error: { code: "22023", message: "refused" } });
    const response = await post(GOOD_BODY);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(fake().wasCalled("rpc:record_timings")).toBe(true);
    expect(logged).toHaveBeenCalled();
  });

  it("is POST only", async () => {
    expect(Object.keys(route).filter((name) => HTTP_METHODS.includes(name))).toEqual(["POST"]);
    expect((await post(GOOD_BODY)).status).toBe(204);
  });
});
