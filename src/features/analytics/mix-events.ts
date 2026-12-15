// Counting what people do in the Midweek Mix, for the admin centre's
// Midweek Mix page: opening the pop-out while a prompt takes answers, hearing
// an answer's preview, and tapping "Open in Spotify" in the player. Each is
// sent to POST /api/mix-events, which records it for the logged-in caller
// (the database keeps one open per prompt and one listen per answer).

type MixEvent = { kind: "open"; promptId: string } | { kind: "listen"; answerId: string } | { kind: "spotify"; answerId: string };

// Sends the event without waiting and without ever throwing: it's only
// bookkeeping, so it must never get in the way of the mix. keepalive lets it
// finish even as the browser switches to Spotify.
function send(event: MixEvent): void {
  try {
    void fetch("/api/mix-events", { method: "POST", keepalive: true, body: JSON.stringify(event) }).catch(() => {});
  } catch {
    // fetch itself failed (very old browser, say): nothing to do.
  }
}

export function recordMixOpen(promptId: string): void {
  send({ kind: "open", promptId });
}

export function recordMixListen(answerId: string): void {
  send({ kind: "listen", answerId });
}

export function recordMixSpotifyOpen(answerId: string): void {
  send({ kind: "spotify", answerId });
}
