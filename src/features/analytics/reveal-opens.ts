// Counting who opens the reveal, for the admin centre's reveal open rate. The
// database's record_reveal_open() keeps the first time per person per reveal,
// and only for a reveal they picked for.

// Tells the server the Feed is showing this reveal's picks (POST
// /api/reveal-opens), without waiting and without ever throwing: it's only
// bookkeeping, so it must never get in the way of the Feed.
export function recordRevealOpen(revealAt: number): void {
  try {
    void fetch("/api/reveal-opens", { method: "POST", keepalive: true, body: JSON.stringify({ revealAt }) }).catch(() => {});
  } catch {
    // fetch itself failed (very old browser, say): nothing to do.
  }
}

// Records the open once the Feed is really on screen: now, or when a hidden
// tab comes back into view. A Feed left open in the background refreshes
// itself at the reveal, which isn't someone looking at it, and only the first
// open is kept. Returns the clean-up.
export function recordRevealOpenWhenSeen(revealAt: number): () => void {
  if (typeof document === "undefined" || document.visibilityState !== "hidden") {
    recordRevealOpen(revealAt);
    return () => {};
  }
  const stop = () => document.removeEventListener("visibilitychange", onChange);
  const onChange = () => {
    if (document.visibilityState === "hidden") return;
    stop();
    recordRevealOpen(revealAt);
  };
  document.addEventListener("visibilitychange", onChange);
  return stop;
}
