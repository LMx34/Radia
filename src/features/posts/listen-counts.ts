// How many different people have played a post's preview in Radia, and the
// small pill a post shows for it. The counts come from the
// post_listen_counts database function (see getListenCounts).

// The pill's words: "1 listen", "4 listens", or nothing below 1 (or when the
// count is missing), so there's no pill.
export function listenPillLabel(listeners: number | null | undefined): string | null {
  if (typeof listeners !== "number" || !(listeners >= 1)) return null;
  return `${listeners} ${listeners === 1 ? "listen" : "listens"}`;
}
