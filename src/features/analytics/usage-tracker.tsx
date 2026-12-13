"use client";

import { useEffect } from "react";
import { useReportWebVitals } from "next/web-vitals";
import { shouldReportActivity } from "@/features/analytics/activity";
import { pageName } from "@/features/analytics/page-name";
import { recordTiming } from "@/features/analytics/timing-queue";
import type { TimingKind } from "@/features/analytics/timings";

// For the admin centre: tells the server the app is in use (at most every 5
// minutes, see activity.ts), and records how long full page loads take.
// Rendered once in each logged-in layout. Nothing personal is sent: only
// that you're here, and timings with a page's name.
//
// The admin centre renders it with countsAsVisit={false}: its pages record
// load timings but never a visit, so time spent only in the admin centre
// isn't a visit or an active day.

// Shared by every page of one open app, so moving around doesn't re-send.
let lastActivitySentAt: number | null = null;

function reportActivity() {
  const now = Date.now();
  if (!shouldReportActivity(lastActivitySentAt, now)) return;
  lastActivitySentAt = now;
  void fetch("/api/activity", { method: "POST", keepalive: true }).catch(() => {});
}

const PAGE_LOAD_KINDS: Record<string, TimingKind> = {
  TTFB: "page-ttfb",
  FCP: "page-fcp",
  LCP: "page-lcp",
};

// The kinds already sent for this document. A tracker mounting after moving
// inside Radia (logging in, or going between the app and the admin centre)
// is told about the document's first load again, so each is sent only once.
const pageLoadsSent = new Set<TimingKind>();

// Must keep the same reference, or metrics are reported more than once.
function reportPageLoad(metric: { name: string; value: number; navigationType?: string }) {
  const kind = PAGE_LOAD_KINDS[metric.name];
  // Only whole-page loads: moving between pages inside Radia isn't one.
  if (!kind || metric.navigationType === "soft-navigation" || pageLoadsSent.has(kind)) return;
  pageLoadsSent.add(kind);
  recordTiming(kind, metric.value, true, pageName(loadedPath()));
}

// The page the document first loaded, which may not be the one showing now.
function loadedPath(): string {
  const [entry] = performance.getEntriesByType("navigation");
  try {
    return entry ? new URL(entry.name).pathname : window.location.pathname;
  } catch {
    return window.location.pathname;
  }
}

// Says the app is in use now and whenever it comes back into view, unless
// this page doesn't count as a visit (the admin centre), when it sends
// nothing at all. Returns the clean-up.
export function startActivityReports(countsAsVisit: boolean): () => void {
  if (!countsAsVisit) return () => {};
  reportActivity();
  const onVisible = () => {
    if (document.visibilityState === "visible") reportActivity();
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => document.removeEventListener("visibilitychange", onVisible);
}

export function UsageTracker({ countsAsVisit = true }: { countsAsVisit?: boolean }) {
  useReportWebVitals(reportPageLoad);

  useEffect(() => startActivityReports(countsAsVisit), [countsAsVisit]);

  return null;
}
