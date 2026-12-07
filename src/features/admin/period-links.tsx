import Link from "next/link";

// A period slicer: a segmented row of choices kept in the address (e.g.
// ?period=30), with the current one selected. The first choice is the default
// and has no query. It sits once at the top of a page and sets the period of
// everything below it.
export function PeriodLinks<T extends string | number>({
  path,
  param,
  choices,
  current,
}: {
  path: string;
  param: string;
  choices: readonly { value: T; label: string }[];
  current: T;
}) {
  return (
    <nav aria-label="Period" className="inline-flex rounded-md border border-admin-border bg-admin-card p-0.5">
      {choices.map(({ value, label }, index) => {
        const selected = value === current;
        return (
          <Link
            key={String(value)}
            href={index === 0 ? path : `${path}?${param}=${value}`}
            aria-current={selected ? "true" : undefined}
            scroll={false}
            className={`flex min-h-10 items-center rounded px-3.5 text-sm font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-admin-accent ${
              selected ? "bg-admin-raised text-admin-text shadow-[inset_0_-2px_0_var(--color-admin-accent)]" : "text-admin-text-2 hover:text-admin-text"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
