// Recording Midweek Mix events (src/features/analytics/mix-events.ts) for the
// admin centre's Midweek Mix page: opening the pop-out while a prompt is
// taking answers, an answer's preview starting to play, and a tap on "Open in
// Spotify" in the mix player. Each helper sends one keepalive
// POST /api/mix-events with its body ({"kind":"open","promptId":…},
// {"kind":"listen","answerId":…} or {"kind":"spotify","answerId":…}), doesn't
// wait for it and never throws: it's only bookkeeping.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordMixListen, recordMixOpen, recordMixSpotifyOpen } from "@/features/analytics/mix-events";

const PROMPT_ID = "5b0c6a3e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const ANSWER_ID = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";

type Sent = { path: string; method: string; keepalive: boolean; body: unknown };

let sent: Sent[];
let fetchMock: ReturnType<typeof vi.fn>;

function pathOf(input: unknown): string {
  const address = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
  return new URL(address, "https://radia.test").pathname;
}

function bodyOf(init?: RequestInit): unknown {
  const body = init?.body;
  if (typeof body !== "string") return body === undefined ? undefined : "(not a string)";
  try {
    return JSON.parse(body);
  } catch {
    return `(not JSON) ${body}`;
  }
}

function remember(input: unknown, init?: RequestInit) {
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  const keepalive = init?.keepalive ?? (input instanceof Request ? input.keepalive : false);
  sent.push({ path: pathOf(input), method: method.toUpperCase(), keepalive: keepalive === true, body: bodyOf(init) });
}

const HELPERS = [
  ["recordMixOpen", () => recordMixOpen(PROMPT_ID), { kind: "open", promptId: PROMPT_ID }],
  ["recordMixListen", () => recordMixListen(ANSWER_ID), { kind: "listen", answerId: ANSWER_ID }],
  ["recordMixSpotifyOpen", () => recordMixSpotifyOpen(ANSWER_ID), { kind: "spotify", answerId: ANSWER_ID }],
] as const;

const request = (body: unknown): Sent => ({ path: "/api/mix-events", method: "POST", keepalive: true, body });

// Calls a helper and says whether it returned or threw.
function outcomeOf(call: () => void): unknown {
  try {
    call();
    return "returned";
  } catch (error) {
    return error;
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

beforeEach(() => {
  sent = [];
  fetchMock = vi.fn((input: unknown, init?: RequestInit) => {
    remember(input, init);
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each(HELPERS)("%s", (_name, call, body) => {
  it("sends one keepalive POST to /api/mix-events with its kind and id", () => {
    call();
    expect(sent).toEqual([request(body)]);
  });

  it("sends one request each time it's called", () => {
    call();
    call();
    expect(sent).toEqual([request(body), request(body)]);
  });

  it("returns straight away, without waiting for the server", () => {
    fetchMock.mockImplementation((input: unknown, init?: RequestInit) => {
      remember(input, init);
      return new Promise<Response>(() => {});
    });
    const result = (call as () => unknown)();
    expect(result).toBeUndefined();
    expect(sent).toEqual([request(body)]);
  });

  it("never throws, or leaves a rejection unhandled, when the request fails", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      fetchMock.mockImplementation((input: unknown, init?: RequestInit) => {
        remember(input, init);
        return Promise.reject(new TypeError("Failed to fetch"));
      });
      const outcome = outcomeOf(call);
      await settle();
      expect(outcome).toBe("returned");
      expect(sent).toEqual([request(body)]);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("never throws when fetch throws straight away", async () => {
    fetchMock.mockImplementation((input: unknown, init?: RequestInit) => {
      remember(input, init);
      throw new TypeError("fetch is broken");
    });
    const outcome = outcomeOf(call);
    await settle();
    expect(outcome).toBe("returned");
    expect(sent).toEqual([request(body)]);
  });

  it("never throws when the server answers with an error (logged out, say)", async () => {
    fetchMock.mockImplementation((input: unknown, init?: RequestInit) => {
      remember(input, init);
      return Promise.resolve(Response.json({ error: "Please log in again." }, { status: 401 }));
    });
    const outcome = outcomeOf(call);
    await settle();
    expect(outcome).toBe("returned");
    expect(sent).toEqual([request(body)]);
  });

  it("sends nothing to the playback or Spotify opens counters", () => {
    call();
    expect(sent.map((one) => one.path)).toEqual(["/api/mix-events"]);
  });
});
