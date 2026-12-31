// "You", beside your own name. It never shrinks in a row with a long name,
// unless `className` says otherwise.
export function YouPill({ className = "shrink-0" }: { className?: string }) {
  return (
    <span className={`${className} rounded-full bg-lilac-tint px-2 py-0.5 text-[11px] font-medium text-lilac-tint-text`}>
      You
    </span>
  );
}
