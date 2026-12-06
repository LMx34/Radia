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
  return <p className="mt-2 text-center text-balance text-lilac-soft">{children}</p>;
}

// A short note that matters, in a box: "You'll log in once more…".
export function Callout({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 rounded-2xl border border-lilac/20 bg-lilac/10 px-4 py-3 text-sm text-balance text-lilac-soft">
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
    <li className="flex items-start gap-3 rounded-2xl bg-plum/70 p-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-grape text-lilac-soft">{icon}</span>
      <span className="min-w-0 flex-1 pt-0.5 text-[15px] leading-snug">{children}</span>
    </li>
  );
}

// Smaller text under an instruction.
export function Hint({ children }: { children: ReactNode }) {
  return <span className="mt-1 block text-sm text-mist">{children}</span>;
}

// The buttons at the bottom of a screen, with "Not now" last (left out once
// the step is done).
// The notifications step calls it "Maybe later", and adds "Don’t ask me again"
// beside it.
export function Actions({
  children,
  onNotNow,
  notNowLabel = "Not now",
  onNeverAsk,
}: {
  children?: ReactNode;
  onNotNow?: () => void;
  notNowLabel?: string;
  onNeverAsk?: () => void;
}) {
  return (
    <div className="mt-auto flex flex-col gap-3 pt-8">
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
      className="rounded-full px-4 py-2 text-sm font-medium text-mist underline-offset-4 transition hover:text-lilac-soft hover:underline"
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
      className="flex w-full items-center justify-center gap-2 rounded-full bg-lilac py-3 font-semibold text-night transition hover:bg-lilac-soft disabled:opacity-60"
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
      className="w-full rounded-full border border-lilac/40 py-3 font-semibold text-lilac transition hover:bg-lilac/10"
    >
      {children}
    </button>
  );
}

// A note that appears after a tap ("Still blocked…"), read out by screen
// readers.
export function StatusNote({ children }: { children: ReactNode }) {
  return (
    <p aria-live="polite" className="min-h-5 text-center text-sm font-medium text-lilac-soft">
      {children}
    </p>
  );
}
