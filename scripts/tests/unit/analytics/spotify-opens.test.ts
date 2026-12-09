// Counting Spotify opens (src/features/analytics/spotify-opens.ts): tapping
// "Open in Spotify" on a post calls recordSpotifyOpen(), which tells the
// server (POST /api/spotify-opens) with a keepalive request, so it survives
// the page losing focus as Spotify opens. It never waits and never throws:
// it's only bookkeeping, and must never get in the way of opening Spotify.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordSpotifyOpen } from "@/features/analytics/spotify-opens";

type Sent = { path: string; method: string; keepalive: boolean };

let sent: Sent[];
let fetchMock: ReturnType<typeof vi.fn>;

function pathOf(input: unknown): string {
  const address = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
  return new URL(address, "https://radia.test").pathname;
}

function remember(input: unknown, init?: RequestInit) {
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  const keepalive = init?.keepalive ?? (input instanceof Request ? input.keepalive : false);
  sent.push({ path: pathOf(input), method: method.toUpperCase(), keepalive: keepalive === true });
}

// Calls recordSpotifyOpen() and says whether it returned or threw.
function outcomeOfRecording(): unknown {
  try {
    recordSpotifyOpen();
    return "returned";
  } catch (error) {
    return error;
  }
}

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

describe("recordSpotifyOpen", () => {
  it("sends one keepalive POST to /api/spotify-opens", () => {
    recordSpotifyOpen();
    expect(sent).toEqual([{ path: "/api/spotify-opens", method: "POST", keepalive: true }]);
  });

  it("sends one request each time it's called", () => {
    recordSpotifyOpen();
    recordSpotifyOpen();
    expect(sent).toEqual([
      { path: "/api/spotify-opens", method: "POST", keepalive: true },
      { path: "/api/spotify-opens", method: "POST", keepalive: true },
    ]);
  });

  it("returns straight away, without waiting for the server", () => {
    fetchMock.mockImplementation((input: unknown, init?: RequestInit) => {
      remember(input, init);
      return new Promise<Response>(() => {});
    });
    const result = recordSpotifyOpen() as unknown;
    expect(result).toBeUndefined();
    expect(sent).toEqual([{ path: "/api/spotify-opens", method: "POST", keepalive: true }]);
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
      const outcome = outcomeOfRecording();
      // Let the rejected request settle, so an unhandled rejection would show.
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(outcome).toBe("returned");
      expect(sent).toEqual([{ path: "/api/spotify-opens", method: "POST", keepalive: true }]);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("never throws when the server answers with an error (logged out, say)", async () => {
    fetchMock.mockImplementation((input: unknown, init?: RequestInit) => {
      remember(input, init);
      return Promise.resolve(Response.json({ error: "Please log in again." }, { status: 401 }));
    });
    const outcome = outcomeOfRecording();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(outcome).toBe("returned");
    expect(sent).toEqual([{ path: "/api/spotify-opens", method: "POST", keepalive: true }]);
  });

  it("never throws even when fetch throws straight away", async () => {
    fetchMock.mockImplementation((input: unknown, init?: RequestInit) => {
      remember(input, init);
      throw new TypeError("fetch is broken");
    });
    const outcome = outcomeOfRecording();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(outcome).toBe("returned");
    expect(sent).toEqual([{ path: "/api/spotify-opens", method: "POST", keepalive: true }]);
  });
});
