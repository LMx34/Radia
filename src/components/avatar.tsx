// A round avatar showing the first letter of someone's name.
// (Profile photos arrive in Stage 2.)
const SIZES = {
  sm: "size-8 text-sm",
  md: "size-10 text-base",
  lg: "size-24 text-4xl",
};

export function Avatar({ name, size = "md" }: { name: string; size?: keyof typeof SIZES }) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full bg-lilac font-bold text-night ${SIZES[size]}`}
    >
      {initial(name)}
    </span>
  );
}

// The first character as people see it (so emoji and accents stay whole).
function initial(name: string): string {
  const segments = new Intl.Segmenter("en", { granularity: "grapheme" }).segment(name.trim());
  const first = segments[Symbol.iterator]().next().value?.segment;
  return first ? first.toLocaleUpperCase("en-GB") : "?";
}
