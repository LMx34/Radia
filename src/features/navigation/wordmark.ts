// Tapping "Radia" in Home's header: back to the top if Home is scrolled down
// at all, otherwise a refresh, like pull to refresh. An iPhone's bounce past
// the top can report a scroll below 0, which counts as being at the top.
export function wordmarkTap(scrollY: number): "scroll-to-top" | "refresh" {
  return scrollY >= 1 ? "scroll-to-top" : "refresh";
}
