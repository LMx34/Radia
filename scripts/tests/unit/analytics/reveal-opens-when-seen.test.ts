// The Feed reports a reveal as opened only once it's on screen
// (recordRevealOpenWhenSeen in src/features/analytics/reveal-opens.ts): a
// Feed left in a background tab refreshes itself at the reveal, and that
// alone mustn't count, as only the first open is kept.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordRevealOpenWhenSeen } from "@/features/analytics/reveal-opens";

const REVEAL = Date.parse("2026-12-20T03:00:00.000Z");

let page: EventTarget & { visibilityState: string };
let sent: unknown[];

beforeEach(() => {
  page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  sent = [];
  vi.stubGlobal("document", page);
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    sent.push([path, JSON.parse(String(init.body))]);
    return Promise.resolve(new Response(null, { status: 204 }));
  });
});

const show = (visibilityState: string) => {
  page.visibilityState = visibilityState;
  page.dispatchEvent(new Event("visibilitychange"));
};
const OPEN = ["/api/reveal-opens", { revealAt: REVEAL }];

describe("recordRevealOpenWhenSeen", () => {
  it("reports straight away, once, when the Feed is on screen", () => {
    recordRevealOpenWhenSeen(REVEAL);
    show("hidden");
    show("visible");
    expect(sent).toEqual([OPEN]);
  });

  it("waits in a hidden tab, then reports once when it's looked at", () => {
    page.visibilityState = "hidden";
    recordRevealOpenWhenSeen(REVEAL);
    show("hidden");
    expect(sent).toEqual([]);
    show("visible");
    show("hidden");
    show("visible");
    expect(sent).toEqual([OPEN]);
  });

  it("reports nothing if the Feed goes away before it's looked at", () => {
    page.visibilityState = "hidden";
    recordRevealOpenWhenSeen(REVEAL)();
    show("visible");
    expect(sent).toEqual([]);
  });
});
