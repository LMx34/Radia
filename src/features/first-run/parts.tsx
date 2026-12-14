import { SECONDARY_BUTTON } from "@/components/buttons";
import type { ReactNode } from "react";

// The pieces every first-run setup screen is made of, so they all look alike.

// The screen's title. The setup window puts the focus here when it opens,
// so screen readers start with it.
export function StepTitle({ children }: { children: ReactNode }) {
  return (
    <h2 id="setup-title" tabIndex={-1} className="mt-6 text-center text-2xl font-semibold text-balance outline-none">
      {children}
    </h2>
  );
}

export function StepLead({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-center text-balance text-text-2">{children}</p>;
}

// A short note that matters, in a box: "You'll log in once more…".
export function Callout({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 rounded-2xl border border-line bg-lilac/10 px-4 py-3 text-sm text-balance text-text-2">
      {children}
    </p>
  );
}

export function Instructions({ children }: { children: ReactNode }) {
  return <ol className="mt-5 flex flex-col gap-3">{children}</ol>;
}

// One numbered instruction, with a picture of the button to look for.
export function Instruction({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 rounded-2xl bg-surface p-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-raised text-text-2">{icon}</span>
      <span className="min-w-0 flex-1 pt-0.5 text-[15px] leading-snug">{children}</span>
    </li>
  );
}

// Smaller text under an instruction.
export function Hint({ children }: { children: ReactNode }) {
  return <span className="mt-1 block text-sm text-text-muted">{children}</span>;
}

// The buttons at the bottom of a screen, with "Not now" last (left out once
// the step is done).
// The notifications step calls it "Maybe later", and adds "Don’t ask me again"
// beside it.
// "space" is the least room above them. Screens that must fit a 390×844
// phone without scrolling take "compact", or "none" when a StatusNote at the
// top (empty until something goes wrong) already leaves the gap.
const SPACE_ABOVE = { normal: "pt-8", compact: "pt-5", none: "pt-0" } as const;

export function Actions({
  children,
  onNotNow,
  notNowLabel = "Not now",
  onNeverAsk,
  space = "normal",
}: {
  children?: ReactNode;
  onNotNow?: () => void;
  notNowLabel?: string;
  onNeverAsk?: () => void;
  space?: keyof typeof SPACE_ABOVE;
}) {
  return (
    <div className={`mt-auto flex flex-col gap-3 ${SPACE_ABOVE[space]}`}>
      {children}
      {(onNotNow || onNeverAsk) && (
        <div className="flex flex-wrap items-center justify-center gap-x-2">
          {onNotNow && (
            <TextButton onClick={onNotNow} data-setup-not-now>
              {notNowLabel}
            </TextButton>
          )}
          {onNeverAsk && (
            <TextButton onClick={onNeverAsk} data-setup-never-ask>
              Don’t ask me again
            </TextButton>
          )}
        </div>
      )}
    </div>
  );
}

function TextButton({ children, onClick, ...data }: { children: ReactNode; onClick: () => void } & Record<`data-${string}`, boolean>) {
  return (
    <button
      type="button"
      onClick={onClick}
      {...data}
      className="min-h-11 rounded-full px-4 text-sm font-medium text-text-muted underline-offset-4 transition hover:text-lilac-hover hover:underline"
    >
      {children}
    </button>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled = false,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center justify-center gap-2 rounded-full bg-lilac py-3 font-semibold text-on-lilac transition hover:bg-lilac-hover disabled:opacity-60"
    >
      {children}
    </button>
  );
}

export function SecondaryButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full ${SECONDARY_BUTTON}`}
    >
      {children}
    </button>
  );
}

// A note that appears after a tap ("Still blocked…"), read out by screen
// readers.
export function StatusNote({ children }: { children: ReactNode }) {
  return (
    <p aria-live="polite" className="min-h-5 text-center text-sm font-medium text-text-2">
      {children}
    </p>
  );
}
