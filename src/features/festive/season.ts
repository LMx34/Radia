// Which festive look is on today, if any (FESTIVE_SEASONS in src/config.ts).
//
// The decorations are always in the page but hidden by CSS unless <html> has
// data-festive set to their theme (the `christmas:` and `new-year:` variants
// in globals.css). A small script in the root layout sets it in the browser,
// so pages stay cacheable (no clock on the server). Next runs it as soon as
// its own code has loaded, just before the page becomes interactive, so on a
// slow connection the decorations can appear a moment after the page;
// nothing moves when they do, as they take no room.
//
// `festiveTheme` is turned into that script's source with toString(), so it
// must stay self-contained: no imports, no outside names, plain JavaScript
// only (plain loops, so no compiler swaps in a helper function).

export type FestiveSeason = { readonly theme: string; readonly from: string; readonly to: string };

export function festiveTheme(now: number, seasons: readonly FestiveSeason[], timeZone: string): string | null {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timeZone, month: "2-digit", day: "2-digit" }).formatToParts(
    new Date(now),
  );
  let month = "";
  let day = "";
  for (let index = 0; index < parts.length; index++) {
    if (parts[index].type === "month") month = parts[index].value;
    if (parts[index].type === "day") day = parts[index].value;
  }
  const today = month + "-" + day;
  for (let index = 0; index < seasons.length; index++) {
    const season = seasons[index];
    // "MM-DD" strings sort like dates. A window across New Year wraps round.
    const on =
      season.from <= season.to
        ? today >= season.from && today <= season.to
        : today >= season.from || today <= season.to;
    if (on) return season.theme;
  }
  return null;
}

// The script for the root layout: marks <html> with today's theme, and
// checks again whenever Radia comes back on screen, as a phone can resume
// the app days later without reloading it (say, from New Year's Eve into
// New Year). If anything goes wrong, the page just stays undecorated.
export function festiveScript(seasons: readonly FestiveSeason[], timeZone: string): string {
  return `(function () {
  var themeOf = ${festiveTheme.toString()};
  function mark() {
    try {
      var theme = themeOf(Date.now(), ${JSON.stringify(seasons)}, ${JSON.stringify(timeZone)});
      if (theme) document.documentElement.setAttribute("data-festive", theme);
      else document.documentElement.removeAttribute("data-festive");
    } catch (error) {}
  }
  mark();
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") mark();
  });
})();`;
}
