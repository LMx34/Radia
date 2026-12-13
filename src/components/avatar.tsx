import Image from "next/image";

// A round avatar: the person's profile photo if they have one, otherwise the
// first letter of their name, with a thin ring. Your own avatar (`own`, as
// in the top-right corner) is rose; everyone else's is plain.
const SIZES = {
  xs: { className: "size-5 text-[0.625rem]", pixels: 20 },
  sm: { className: "size-8 text-sm", pixels: 32 },
  header: { className: "size-9 text-sm", pixels: 36 },
  homeHeader: { className: "size-12 text-lg", pixels: 48 }, // Home's header, beside the Midweek Mix CD
  md: { className: "size-10 text-base", pixels: 40 },
  story: { className: "size-11.5 text-lg", pixels: 46 }, // the middle of a CD on the Feed's Midweek Mix bar
  lg: { className: "size-21 text-3xl", pixels: 84 },
};

export function Avatar({
  name,
  photo,
  size = "md",
  own = false,
}: {
  name: string;
  photo?: string | null; // where the photo is kept, e.g. "<user id>/<file>.jpg"
  size?: keyof typeof SIZES;
  own?: boolean;
}) {
  const { className, pixels } = SIZES[size];
  const ring = own ? "ring-1 ring-rose-tint-line" : "ring-1 ring-line-strong";

  if (photo) {
    return (
      <Image
        src={photoUrl(photo)}
        alt=""
        width={pixels}
        height={pixels}
        unoptimized // already small, and private: served only to signed-in people
        // Photos are tiny, usually near the top of the page, and often shown
        // twice (your own in the corner and on the page), so load them straight away.
        loading="eager"
        className={`shrink-0 rounded-full bg-avatar object-cover ${ring} ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full font-semibold ${
        own ? "bg-rose-tint text-rose-tint-text" : "bg-avatar text-text"
      } ${ring} ${className}`}
    >
      {initial(name)}
    </span>
  );
}

// Photos are private, so they're fetched through the app (see
// src/app/api/avatars), which checks the viewer is logged in.
export function photoUrl(photo: string): string {
  return `/api/avatars/${photo}`;
}

// The first character as people see it (so emoji and accents stay whole).
function initial(name: string): string {
  const segments = new Intl.Segmenter("en", { granularity: "grapheme" }).segment(name.trim());
  const first = segments[Symbol.iterator]().next().value?.segment;
  return first ? first.toLocaleUpperCase("en-GB") : "?";
}
