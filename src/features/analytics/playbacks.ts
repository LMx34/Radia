// Counting song playbacks for the admin centre. A playback is a tap that
// starts a preview from its start: the first play, or playing again after it
// finished. Resuming a paused preview part-way through doesn't count again.
// The database's record_playback() adds it to the person's count for today
// (Brisbane), never storing which song.

// Whether starting to play from this state would count as a new playback.
export function isFreshPlay(audio: { currentTime: number; ended: boolean }): boolean {
  return audio.ended || audio.currentTime === 0;
}

// Tells the server a preview started (POST /api/playbacks), without waiting
// and without ever throwing: it's only bookkeeping, so it must never get in
// the way of the music.
// Stub for /feature post-listen-counts: replaced by the implementation.
export function recordPlayback(pickId?: string): void {
  void pickId;
  try {
    void fetch("/api/playbacks", { method: "POST", keepalive: true }).catch(() => {});
  } catch {
    // fetch itself failed (very old browser, say): nothing to do.
  }
}
