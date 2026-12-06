// On the Feed: the post at the top of the screen (the first that reaches past
// the top third of it), and where its top is. Null when there's none in view,
// including while the Feed is hidden in the background.
export function postInView(): { id: string; offset: number } | null {
  for (const post of document.querySelectorAll<HTMLElement>("article[data-post]")) {
    if (post.getClientRects().length === 0) continue; // hidden
    const { top, bottom } = post.getBoundingClientRect();
    if (bottom > window.innerHeight / 3 && post.dataset.post) return { id: post.dataset.post, offset: Math.round(top) };
  }
  return null;
}
