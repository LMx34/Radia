import { useId } from "react";

// An on/off switch in Settings, with its name and what it does beside it.
// `id` names it for the tests and the browser checks (data-switch).
export function Switch({
  id: name,
  label,
  hint,
  on,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <span className="min-w-0">
        <span id={`${id}-label`} className="block font-medium">
          {label}
        </span>
        <span id={`${id}-hint`} className="block text-sm text-text-muted">
          {hint}
        </span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
        data-switch={name}
        onClick={() => onChange(!on)}
        // The track is 28px tall; the ::before layer makes the tap area 44px.
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors before:absolute before:-inset-x-1 before:-inset-y-2 before:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac ${
          on ? "bg-lilac" : "bg-surface-raised ring-1 ring-line-strong"
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-block size-5 rounded-full shadow transition-transform motion-reduce:transition-none ${
            on ? "translate-x-6 bg-bg" : "translate-x-1 bg-text-muted"
          }`}
        />
      </button>
    </div>
  );
}
