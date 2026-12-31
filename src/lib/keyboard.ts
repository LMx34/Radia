// Phones' on-screen keyboards cover the bottom of the page without making
// it shorter, so things just under a text box can end up hidden while you
// type: a form's button, or a search's results. These run when a text box
// is focused, and do nothing on computers. They scroll the page, or, inside a
// full-screen window that scrolls by itself (data-keyboard-scroller), that.

// Once the keyboard is up, scrolls the page just enough to show `element`
// (such as "Save pick" under the caption) above it.
export function keepAboveKeyboard(element: HTMLElement | null) {
  const viewport = window.visualViewport;
  if (!element || !viewport || !onPhone()) return;
  onceKeyboardIsUp(viewport, () => {
    const bottom = element.getBoundingClientRect().bottom;
    let visibleBottom = viewport.offsetTop + viewport.height;
    // The bottom bar, if it's showing above the keyboard (some phones move
    // it up), covers the bottom of what's visible too.
    // (Not over a full-screen window, which covers the bar.)
    const covered = scrollerOf(element) !== window;
    const bar = covered ? undefined : document.querySelector('nav[aria-label="Main"]')?.getBoundingClientRect().top;
    if (bar !== undefined && bar > viewport.offsetTop && bar < visibleBottom) visibleBottom = bar;
    // ...but never so far that the box you're typing in goes off the top.
    const typingTop = document.activeElement?.getBoundingClientRect().top ?? Infinity;
    const scroll = Math.min(bottom - visibleBottom + 16, typingTop - viewport.offsetTop - 12);
    if (bottom > visibleBottom - 8 && scroll > 0) scrollerOf(element).scrollBy({ top: scroll, behavior: "smooth" });
  });
}

// For a search box: once the keyboard is up, scroll it to the top of what
// you can see, so its results have room underneath instead of being hidden
// behind the keyboard.
export function bringSearchToTop(input: HTMLElement | null) {
  const viewport = window.visualViewport;
  if (!input || !viewport || !onPhone()) return;
  onceKeyboardIsUp(viewport, () => {
    const scroll = input.getBoundingClientRect().top - viewport.offsetTop - 12;
    if (scroll > 4) scrollerOf(input).scrollBy({ top: scroll, behavior: "smooth" });
  });
}

// For a part inside a scrolling area (the Midweek Mix pop-out's, which
// shrinks to fit above the keyboard): scrolls that area just enough to show
// all of `part`. If there isn't room for all of it, `first` (the box you're
// typing in) stays in view at the top.
export function scrollToShow(scroller: HTMLElement, part: HTMLElement, first: HTMLElement = part) {
  const room = scroller.getBoundingClientRect();
  const box = part.getBoundingClientRect();
  const below = box.bottom - (room.bottom - SPACE);
  const above = room.top + SPACE - first.getBoundingClientRect().top;
  if (below > 0) scroller.scrollTop += Math.min(below, -above);
  else if (above > 0) scroller.scrollTop -= above;
}

// Runs `show` now, and again whenever `scroller` changes size (the keyboard
// coming or going, or something beside it stepping aside), so what it shows
// stays in view. Returns how to stop.
export function keepShowing(scroller: HTMLElement, show: () => void): () => void {
  show();
  const observer = new ResizeObserver(show);
  observer.observe(scroller);
  return () => observer.disconnect();
}

// Room left between it and the edge, in px.
const SPACE = 8;

function scrollerOf(element: HTMLElement): Element | Window {
  return element.closest("[data-keyboard-scroller]") ?? window;
}

function onPhone(): boolean {
  return window.matchMedia("(pointer: coarse)").matches;
}

// Runs `then` once the keyboard has come up (the visible part of the screen
// shrinks as it does), or after a moment if it was up already.
function onceKeyboardIsUp(viewport: VisualViewport, then: () => void) {
  let waiting = true;
  const onResize = () => {
    if (!waiting) return;
    waiting = false;
    viewport.removeEventListener("resize", onResize);
    setTimeout(then, 60);
  };
  viewport.addEventListener("resize", onResize);
  setTimeout(() => {
    if (!waiting) return;
    waiting = false;
    viewport.removeEventListener("resize", onResize);
    then();
  }, 700);
}
