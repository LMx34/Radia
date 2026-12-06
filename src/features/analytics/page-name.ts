// The name a page's load timings are recorded under (the timing's detail).
// Never the address itself: it can hold IDs and invite codes.

const PAGES: [RegExp, string][] = [
  [/^\/$/, "home"],
  [/^\/feed$/, "feed"],
  [/^\/posts\/[^/]+$/, "post"],
  [/^\/people$/, "people"],
  [/^\/people\/[^/]+$/, "profile"],
  [/^\/groups\/[^/]+$/, "group"],
  [/^\/settings$/, "settings"],
  [/^\/pick$/, "pick"],
  [/^\/(?:add|join)\/[^/]+$/, "invite"],
  [/^\/login$/, "login"],
  [/^\/signup$/, "signup"],
  [/^\/admin(?:\/.*)?$/, "admin"],
];

export function pageName(pathname: string): string {
  // Drop any query string or #…, then a trailing slash (but keep "/").
  let path = pathname.split(/[?#]/, 1)[0] || "/";
  if (path.length > 1) path = path.replace(/\/+$/, "") || "/";
  return PAGES.find(([pattern]) => pattern.test(path))?.[1] ?? "other";
}
