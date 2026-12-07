// Counting song playbacks (src/features/analytics/playbacks.ts). A playback is
// a tap that starts a preview from its start: the first play, or playing again
// after it finished. Resuming a paused preview part-way through doesn't count
// again. recordPlayback() tells the server (POST /api/playbacks) without
// waiting, and never throws: it's only bookkeeping.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isFreshPlay, recordPlayback } from "@/features/analytics/playbacks";

describe("isFreshPlay", () => {
  it("counts a preview that has never been played (at its start)", () => {
    expect(isFreshPlay({ currentTime: 0, ended: false })).toBe(true);
  });

  it("counts playing again after the preview finished", () => {
    expect(isFreshPlay({ currentTime: 30, ended: true })).toBe(true);
    expect(isFreshPlay({ currentTime: 29.98, ended: true })).toBe(true);
  });

  it("doesn't count resuming a paused preview part-way through", () => {
    expect(isFreshPlay({ currentTime: 0, ended: false })).toBe(true);
    expect(isFreshPlay({ currentTime: 12.4, ended: false })).toBe(false);
    expect(isFreshPlay({ currentTime: 0.5, ended: false })).toBe(false);
    expect(isFreshPlay({ currentTime: 29.9, ended: false })).toBe(false);
  });
});

// Whatever recordPlayback() sends, through fetch or navigator.sendBeacon.
type Sent = { path: string; method: string };

let sent: Sent[];
let fetchMock: ReturnType<typeof vi.fn>;
let beaconMock: ReturnType<typeof vi.fn>;

function pathOf(input: unknown): string {
  const address = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
  return new URL(address, "https://radia.test").pathname;
}

beforeEach(() => {
  sent = [];
  fetchMock = vi.fn((input: unknown, init?: RequestInit) => {
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    sent.push({ path: pathOf(input), method: method.toUpperCase() });
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  beaconMock = vi.fn((input: unknown) => {
    sent.push({ path: pathOf(input), method: "POST" });
    return true;
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("navigator", { ...globalThis.navigator, sendBeacon: beaconMock });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("recordPlayback", () => {
  it("sends one POST to /api/playbacks", () => {
    recordPlayback();
    expect(sent).toEqual([{ path: "/api/playbacks", method: "POST" }]);
  });

  it("returns straight away, without waiting for the server", () => {
    fetchMock.mockImplementation((input: unknown, init?: RequestInit) => {
      sent.push({ path: pathOf(input), method: (init?.method ?? "GET").toUpperCase() });
      return new Promise<Response>(() => {});
    });
    const result = recordPlayback() as unknown;
    expect(result).toBeUndefined();
    expect(sent).toEqual([{ path: "/api/playbacks", method: "POST" }]);
  });

  it("never throws when the request fails", async () => {
    fetchMock.mockImplementation((input: unknown, init?: RequestInit) => {
      sent.push({ path: pathOf(input), method: (init?.method ?? "GET").toUpperCase() });
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    beaconMock.mockImplementation((input: unknown) => {
      sent.push({ path: pathOf(input), method: "POST" });
      return false;
    });
    const outcome = (() => {
      try {
        recordPlayback();
        return "returned";
      } catch (error) {
        return error;
      }
    })();
    // Let a rejected request settle, so an unhandled rejection would show.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(outcome).toBe("returned");
    expect(sent.length).toBeGreaterThanOrEqual(1);
    expect(sent.every((request) => request.path === "/api/playbacks" && request.method === "POST")).toBe(true);
  });

  it("never throws even when sending throws straight away", async () => {
    fetchMock.mockImplementation((input: unknown) => {
      sent.push({ path: pathOf(input), method: "POST" });
      throw new TypeError("fetch is broken");
    });
    beaconMock.mockImplementation((input: unknown) => {
      sent.push({ path: pathOf(input), method: "POST" });
      throw new TypeError("sendBeacon is broken");
    });
    const outcome = (() => {
      try {
        recordPlayback();
        return "returned";
      } catch (error) {
        return error;
      }
    })();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(outcome).toBe("returned");
    expect(sent.length).toBeGreaterThanOrEqual(1);
  });
});
