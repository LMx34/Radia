"use client";

// Hides the layout's usual header ("Radia" on the left and the 36px avatar)
// while Home's own header is showing. Next keeps pages you've just left on
// the page, hidden (React's <Activity>), so a plain CSS rule would go on
// hiding it on the Feed and People after a visit to Home. Instead this
// switches its rule off whenever Home is hidden (the ref's clean-up runs
// then), and back on when Home shows again, as Next's guide to preserving
// UI state suggests (node_modules/next/dist/docs/01-app/02-guides/
// preserving-ui-state.md, "Global styles"). Rendered by the server too, so
// Home never flashes the usual header while it loads.
export function HideSiteHeader() {
  return (
    <style
      ref={(style) => {
        if (style) style.media = "";
        return () => {
          if (style) style.media = "not all";
        };
      }}
    >
      {"[data-site-header] { display: none; }"}
    </style>
  );
}
