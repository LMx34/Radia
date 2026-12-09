// recordPlayback() with a post's pick ID (src/features/analytics/playbacks.ts):
// a fresh play of a post's preview sends the same POST /api/playbacks as
// before, with a JSON body {"pickId": "<id>"}, so the server can also record a
// listen. Without a pick ID (Home's own upcoming pick) it sends no body, as
// before. Either way it never waits and never throws.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordPlayback } from "@/features/analytics/playbacks";

const PICK_ID = "33333333-3333-4333-8333-333333333333";

// Whatever recordPlayback() sends, through fetch or navigator.sendBeacon.
type Sent = { path: string; method: string; body: Promise<string | null> };

let sent: Sent[];
let fetchMock: ReturnType<typeof vi.fn>;
let beaconMock: ReturnType<typeof vi.fn>;

function pathOf(input: unknown): string {
  const address = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
  return new URL(address, "https://radia.test").pathname;
}

async function textOf(body: unknown): Promise<string | null> {
  if (body === undefined || body === null) return null;
  if (typeof body === "string") return body;
  if (body instanceof Blob) return body.text();
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return new TextDecoder().decode(body as ArrayBuffer);
  if (body instanceof URLSearchParams) return body.toString();
  return String(body);
}

function record(input: unknown, init?: RequestInit) {
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  const body = init?.body !== undefined ? textOf(init.body) : input instanceof Request ? input.text().then((text) => text || null) : Promise.resolve(null);
  sent.push({ path: pathOf(input), method: method.toUpperCase(), body });
}

// The requests sent, with their bodies read.
async function requests() {
  return Promise.all(sent.map(async (request) => ({ path: request.path, method: request.method, body: await request.body })));
}

const parsed = (body: string | null) => {
  try {
    return body === null ? null : (JSON.parse(body) as unknown);
  } catch {
    return body;
  }
};

beforeEach(() => {
  sent = [];
  fetchMock = vi.fn((input: unknown, init?: RequestInit) => {
    record(input, init);
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  beaconMock = vi.fn((input: unknown, data?: unknown) => {
    sent.push({ path: pathOf(input), method: "POST", body: textOf(data) });
    return true;
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("navigator", { ...globalThis.navigator, sendBeacon: beaconMock });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("recordPlayback with a post's pick ID", () => {
  it("sends one POST to /api/playbacks with the pick ID as a JSON body", async () => {
    recordPlayback(PICK_ID);
    const made = await requests();
    expect(made).toHaveLength(1);
    expect(made[0].path).toBe("/api/playbacks");
    expect(made[0].method).toBe("POST");
    expect(parsed(made[0].body)).toEqual({ pickId: PICK_ID });
  });

  it("sends a body only when given a pick ID: none without one, as before", async () => {
    recordPlayback();
    recordPlayback(PICK_ID);
    const made = await requests();
    expect(made.map((request) => [request.path, request.method])).toEqual([
      ["/api/playbacks", "POST"],
      ["/api/playbacks", "POST"],
    ]);
    expect(made[0].body ?? "").toBe("");
    expect(parsed(made[1].body)).toEqual({ pickId: PICK_ID });
  });

  it("returns straight away, without waiting for the server", async () => {
    fetchMock.mockImplementation((input: unknown, init?: RequestInit) => {
      record(input, init);
      return new Promise<Response>(() => {});
    });
    const result = recordPlayback(PICK_ID) as unknown;
    expect(result).toBeUndefined();
    const made = await requests();
    expect(made).toHaveLength(1);
    expect(parsed(made[0].body)).toEqual({ pickId: PICK_ID });
  });

  it("never throws when the request fails", async () => {
    fetchMock.mockImplementation((input: unknown, init?: RequestInit) => {
      record(input, init);
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    beaconMock.mockImplementation((input: unknown, data?: unknown) => {
      sent.push({ path: pathOf(input), method: "POST", body: textOf(data) });
      return false;
    });
    const outcome = (() => {
      try {
        recordPlayback(PICK_ID);
        return "returned";
      } catch (error) {
        return error;
      }
    })();
    // Let a rejected request settle, so an unhandled rejection would show.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(outcome).toBe("returned");
    const made = await requests();
    expect(made.length).toBeGreaterThanOrEqual(1);
    expect(made.every((request) => request.path === "/api/playbacks" && request.method === "POST")).toBe(true);
    expect(parsed(made[0].body)).toEqual({ pickId: PICK_ID });
  });

  it("never throws even when sending throws straight away", async () => {
    fetchMock.mockImplementation((input: unknown, init?: RequestInit) => {
      record(input, init);
      throw new TypeError("fetch is broken");
    });
    beaconMock.mockImplementation((input: unknown, data?: unknown) => {
      sent.push({ path: pathOf(input), method: "POST", body: textOf(data) });
      throw new TypeError("sendBeacon is broken");
    });
    const outcome = (() => {
      try {
        recordPlayback(PICK_ID);
        return "returned";
      } catch (error) {
        return error;
      }
    })();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(outcome).toBe("returned");
    const made = await requests();
    expect(made.length).toBeGreaterThanOrEqual(1);
    expect(parsed(made[0].body)).toEqual({ pickId: PICK_ID });
  });
});
