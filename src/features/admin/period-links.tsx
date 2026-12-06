import Link from "next/link";

// A row of period choices kept in the address (e.g. ?period=30), with the
// current one highlighted. The first choice is the default and has no query.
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
    <nav aria-label="Period" className="flex gap-1">
      {choices.map(({ value, label }, index) => (
        <Link
          key={String(value)}
          href={index === 0 ? path : `${path}?${param}=${value}`}
          aria-current={value === current ? "true" : undefined}
          scroll={false}
          className={`flex min-h-11 items-center rounded-full px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac ${
            value === current ? "bg-lilac-tint text-lilac" : "text-text-muted hover:text-text"
          }`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
