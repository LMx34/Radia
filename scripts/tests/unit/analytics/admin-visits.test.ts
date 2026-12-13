// Time spent only in the admin centre isn't a visit: its pages record load
// timings but never tell the server the app is in use (POST /api/activity),
// on opening or on coming back into view. The rest of the app still does.
// (src/features/analytics/usage-tracker.tsx and src/app/admin/layout.tsx.)
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/web-vitals", () => ({ useReportWebVitals: () => {} }));

type Listener = () => void;

let listeners: Listener[];
let visibility: string;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetModules(); // A fresh "last sent" time for each test.
  listeners = [];
  visibility = "visible";
  fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("document", {
    get visibilityState() {
      return visibility;
    },
    addEventListener: (_type: string, listener: Listener) => listeners.push(listener),
    removeEventListener: (_type: string, listener: Listener) => {
      listeners = listeners.filter((one) => one !== listener);
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const activityCalls = () => fetchMock.mock.calls.filter(([url]) => url === "/api/activity").length;

describe("activity reports", () => {
  it("an app page reports activity when it opens", async () => {
    const { startActivityReports } = await import("@/features/analytics/usage-tracker");
    const stop = startActivityReports(true);
    expect(activityCalls()).toBe(1);
    stop();
  });

  it("an admin page reports nothing when it opens, or when it comes back into view", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-13T02:00:00Z") });
    const { startActivityReports } = await import("@/features/analytics/usage-tracker");
    const stop = startActivityReports(false);
    expect(listeners).toHaveLength(0);
    vi.advanceTimersByTime(60 * 60 * 1000);
    for (const listener of listeners) listener();
    expect(activityCalls()).toBe(0);
    stop();
  });

  it("moving from the admin centre to the app still reports the app visit", async () => {
    const { startActivityReports } = await import("@/features/analytics/usage-tracker");
    startActivityReports(false)();
    const stop = startActivityReports(true);
    expect(activityCalls()).toBe(1);
    stop();
  });

  it("an app page reports again when it comes back into view after 5 minutes", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-13T02:00:00Z") });
    const { startActivityReports } = await import("@/features/analytics/usage-tracker");
    const stop = startActivityReports(true);
    vi.advanceTimersByTime(5 * 60 * 1000);
    for (const listener of listeners) listener();
    expect(activityCalls()).toBe(2);
    stop();
    expect(listeners).toHaveLength(0);
  });
});

describe("the layouts", () => {
  const source = (path: string) => readFileSync(path, "utf8");

  it("the admin centre's tracker doesn't count visits", () => {
    const admin = source("src/app/admin/layout.tsx");
    expect(admin).toMatch(/<UsageTracker\s+countsAsVisit=\{false\}\s*\/>/);
    expect(admin).not.toMatch(/<UsageTracker\s*\/>/);
  });

  it("the app's tracker still does", () => {
    expect(source("src/app/(app)/layout.tsx")).toMatch(/<UsageTracker\s*\/>/);
  });
});
