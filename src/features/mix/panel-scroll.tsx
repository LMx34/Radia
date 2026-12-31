import type { ReactNode, Ref } from "react";

// A view in the pop-out, filling it under its top bar: whatever stays put,
// round one PanelScroll.
export const PANEL = "flex min-h-0 flex-1 flex-col";

// The part of a view that scrolls. Swiping down from its very top closes the
// pop-out (see popout.tsx), except with `keepOpen`: there's something typed
// or chosen in it that would be thrown away.
export function PanelScroll({
  keepOpen = false,
  flush = false,
  className = "",
  ref,
  children,
}: {
  keepOpen?: boolean;
  flush?: boolean; // to the pop-out's edges, for content with its own padding
  className?: string;
  ref?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div
      ref={ref}
      data-pull-scroll
      data-keep-open={keepOpen ? "" : undefined}
      className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${flush ? "overflow-x-hidden" : "px-4 pb-4"} ${className}`}
    >
      {children}
    </div>
  );
}
