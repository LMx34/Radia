// The two button looks, for links and buttons alike. Lilac means "do
// something", so there's one primary button per screen; everything else is
// secondary.
export const PRIMARY_BUTTON =
  "flex min-h-12 items-center justify-center rounded-full bg-lilac px-5 text-center font-semibold text-on-lilac transition hover:bg-lilac-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac disabled:opacity-60";

export const SECONDARY_BUTTON =
  "flex min-h-11 items-center justify-center rounded-full border border-line-strong px-5 text-center font-medium text-text transition hover:border-focus hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac disabled:opacity-60";

// Small caps labels, such as "YOUR PICK · LOCKS SUNDAY".
export const CAPS_LABEL = "text-[11px] font-semibold tracking-[1px] text-lilac uppercase";
