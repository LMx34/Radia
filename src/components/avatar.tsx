import Image from "next/image";

// A round avatar: the person's profile photo if they have one, otherwise the
// first letter of their name.
const SIZES = {
  xs: { className: "size-5 text-[0.625rem]", pixels: 20 },
  sm: { className: "size-8 text-sm", pixels: 32 },
  md: { className: "size-10 text-base", pixels: 40 },
  lg: { className: "size-24 text-4xl", pixels: 96 },
};

export function Avatar({
  name,
  photo,
  size = "md",
}: {
  name: string;
  photo?: string | null; // where the photo is kept, e.g. "<user id>/<file>.jpg"
  size?: keyof typeof SIZES;
}) {
  const { className, pixels } = SIZES[size];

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
        className={`shrink-0 rounded-full bg-grape object-cover ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full bg-lilac font-bold text-night ${className}`}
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
