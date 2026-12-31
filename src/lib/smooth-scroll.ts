// Scrolls `box` to `top`: smoothly, or straight there for someone who's
// asked their device to reduce motion.
export function scrollSmoothly(box: HTMLElement, top: number) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  box.scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
}
