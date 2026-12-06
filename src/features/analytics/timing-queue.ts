"use client";

import { MAX_TIMING_BATCH, MAX_TIMING_MS, type TimingKind } from "@/features/analytics/timings";

// The browser's timings for the admin centre, queued and sent to
// /api/timings in batches: when 20 are waiting, a little after the last one,
// and always when the page is hidden (the app closed or switched away from).
// Sending never gets in anyone's way: failures are ignored.

type QueuedTiming = { kind: TimingKind; ms: number; ok: boolean; detail: string | null };

const SEND_AFTER_MS = 10_000;
let queue: QueuedTiming[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let listening = false;

export function recordTiming(kind: TimingKind, ms: number, ok: boolean, detail: string | null = null) {
  if (typeof window === "undefined" || !Number.isFinite(ms)) return;
  queue.push({ kind, ms: Math.min(MAX_TIMING_MS, Math.max(0, Math.round(ms))), ok, detail });
  listen();
  if (queue.length >= MAX_TIMING_BATCH) {
    sendTimings();
  } else if (!timer) {
    timer = setTimeout(sendTimings, SEND_AFTER_MS);
  }
}

// Starts a stopwatch; call the result with whether it went well.
export function startTiming(kind: TimingKind, detail: string | null = null) {
  const started = performance.now();
  return (ok: boolean) => recordTiming(kind, performance.now() - started, ok, detail);
}

export function sendTimings() {
  clearTimeout(timer);
  timer = undefined;
  while (queue.length > 0) {
    const body = JSON.stringify({ events: queue.slice(0, MAX_TIMING_BATCH) });
    queue = queue.slice(MAX_TIMING_BATCH);
    // sendBeacon survives the page closing. It sends text/plain, which the
    // route reads as JSON.
    const sent = typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/api/timings", body);
    if (!sent) {
      void fetch("/api/timings", { method: "POST", body, keepalive: true }).catch(() => {});
    }
  }
}

function listen() {
  if (listening) return;
  listening = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") sendTimings();
  });
  window.addEventListener("pagehide", sendTimings);
}
