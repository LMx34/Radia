// Whether it's the Christmas season (CHRISTMAS_SEASON in src/config.ts).
//
// The decorations are always in the page but hidden by CSS unless <html> has
// data-festive="christmas" (the `festive:` variant in globals.css). A small
// script in the root layout sets it in the browser, so pages stay cacheable
// (no clock on the server). Next runs it as soon as its own code has loaded,
// just before the page becomes interactive, so on a slow connection the
// decorations can appear a moment after the page; nothing moves when they
// do, as they take no room.
//
// `inSeason` is turned into that script's source with toString(), so it must
// stay self-contained: no imports, no outside names, plain JavaScript only.

export type FestiveSeason = { from: string; to: string; timeZone: string };

export function inSeason(now: number, season: FestiveSeason): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: season.timeZone,
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(now));
  let month = "";
  let day = "";
  // A plain loop (not for…of), so no compiler swaps in a helper function.
  for (let index = 0; index < parts.length; index++) {
    if (parts[index].type === "month") month = parts[index].value;
    if (parts[index].type === "day") day = parts[index].value;
  }
  const today = month + "-" + day;
  // "MM-DD" strings sort like dates. A window across New Year wraps round.
  return season.from <= season.to
    ? today >= season.from && today <= season.to
    : today >= season.from || today <= season.to;
}

// The script for the root layout: marks <html> during the season. If anything
// goes wrong, the page just stays undecorated.
export function festiveScript(season: FestiveSeason): string {
  return `(function () {
  try {
    if ((${inSeason.toString()})(Date.now(), ${JSON.stringify(season)})) {
      document.documentElement.setAttribute("data-festive", "christmas");
    }
  } catch (error) {}
})();`;
}
