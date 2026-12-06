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

// Must keep the same reference, or metrics are reported more than once.
function reportPageLoad(metric: { name: string; value: number; navigationType?: string }) {
  const kind = PAGE_LOAD_KINDS[metric.name];
  // Only whole-page loads: moving between pages inside Radia isn't one.
  if (!kind || metric.navigationType === "soft-navigation") return;
  recordTiming(kind, metric.value, true, pageName(window.location.pathname));
}

export function UsageTracker() {
  useReportWebVitals(reportPageLoad);

  useEffect(() => {
    reportActivity();
    const onVisible = () => {
      if (document.visibilityState === "visible") reportActivity();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  return null;
}
