// Tells "Back" (or "Forward") apart from arriving by a link: the browser
// fires `popstate` for a back or forward within Radia, and this notes the
// address it went to and when. When Back reloads the whole page instead
// (after Radia has been in the background a while, say), the browser says so
// in the page's navigation entry. Tapping a link clears the note, so arriving
// at the same address by a link counts as a link. It starts listening when
// first imported (the logged-in layout's ResumeTracker imports it, so it's
// listening from the start).

// How long after a back or forward a page may still ask (it can take a
// moment to load).
const WITHIN_MS = 10_000;

let traversal: { href: string; at: number } | null = null;

if (typeof window !== "undefined") {
  const entry = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (entry?.type === "back_forward") traversal = { href: window.location.href, at: performance.now() };
  window.addEventListener("popstate", () => {
    traversal = { href: window.location.href, at: performance.now() };
  });
  document.addEventListener(
    "click",
    (event) => {
      if (event.target instanceof Element && event.target.closest("a[href]")) traversal = null;
    },
    true,
  );
}

// Whether you've just come back to `href` with Back or Forward. Asking
// doesn't use the answer up, as React may run a page's effects twice.
export function comingBack(href: string): boolean {
  return traversal !== null && traversal.href === href && performance.now() - traversal.at < WITHIN_MS;
}
