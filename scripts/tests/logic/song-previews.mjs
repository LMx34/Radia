// Checks how songs are matched to Apple's 30-second previews
// (src/features/pick/song-previews.ts), using small saved examples, so no internet is
// needed. Add --online to also look up a few real songs on iTunes.
//
// Run it with: npm run test:previews   (or: npm run test:previews -- --online)

import { choosePreview, findPreviewUrl, splitArtists, stripExtras } from "../../../src/features/pick/song-previews.ts";

let failures = 0;
function check(description, passed, detail) {
  console.log(`  ${passed ? "PASS" : "FAIL"}  ${description}${!passed && detail ? ` (${detail})` : ""}`);
  if (!passed) failures += 1;
}

const apple = (name) => `https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/${name}.m4a`;
const song = (trackName, artistName, trackTimeMillis, name) => ({
  trackName,
  artistName,
  trackTimeMillis,
  previewUrl: apple(name),
});

console.log("Tidying titles and artists");
check("Drops '(Remastered 2011)'", stripExtras("Hey Jude (Remastered 2015)") === "Hey Jude");
check("Drops ' - Remastered'", stripExtras("Wonderwall - Remastered") === "Wonderwall");
check("Drops '[Remix]' and 'feat. …'", stripExtras("Old Town Road [Remix] feat. Billy Ray Cyrus") === "Old Town Road");
check("Keeps dashes inside words", stripExtras("Run-D.M.C. Medley") === "Run-D.M.C. Medley");
check(
  "Splits 'Calvin Harris, Dua Lipa'",
  JSON.stringify(splitArtists("Calvin Harris, Dua Lipa")) === JSON.stringify(["Calvin Harris", "Dua Lipa"]),
);
check(
  "Splits 'Simon & Garfunkel' the same way on both sides",
  JSON.stringify(splitArtists("Simon & Garfunkel")) === JSON.stringify(["Simon", "Garfunkel"]),
);

console.log("\nChoosing the right song");
{
  const results = [
    song("Mr. Brightside", "The Killers", 223973, "direct-hits"),
    song("Mr. Brightside", "The Killers", 222973, "hot-fuss"),
    song("Mr. Brightside", "The Killers", 223027, "rebel-diamonds"),
  ];
  const chosen = choosePreview({ trackName: "Mr. Brightside", artistName: "The Killers", durationMs: 222973 }, results);
  check("An exact match wins, picking the version with the same length", chosen === apple("hot-fuss"), chosen);
}
{
  const results = [
    song("Dancing Queen", "Meryl Streep, Julie Walters & Christine Baranski", 244227, "mamma-mia"),
    song("Dancing Queen", "ABBA", 231844, "arrival"),
  ];
  const chosen = choosePreview({ trackName: "Dancing Queen", artistName: "ABBA", durationMs: 231844 }, results);
  check("Covers by other artists are skipped", chosen === apple("arrival"), chosen);
}
{
  const results = [song("Hallelujah", "Pentatonix", 270000, "pentatonix")];
  const chosen = choosePreview({ trackName: "Hallelujah", artistName: "Jeff Buckley", durationMs: 413000 }, results);
  check("With no artist in common, there's no preview", chosen === null, chosen);
}
{
  const results = [song("Wonderwall", "Oasis", 258773, "wonderwall")];
  const chosen = choosePreview({ trackName: "Wonderwall - Remastered", artistName: "Oasis", durationMs: 258906 }, results);
  check("'Remastered' on Spotify still matches", chosen === apple("wonderwall"), chosen);
}
{
  const results = [song("One Kiss", "Calvin Harris & Dua Lipa", 214847, "one-kiss")];
  const chosen = choosePreview(
    { trackName: "One Kiss (with Dua Lipa)", artistName: "Calvin Harris, Dua Lipa", durationMs: 214846 },
    results,
  );
  check("Featured artists listed differently still match", chosen === apple("one-kiss"), chosen);
}
{
  const results = [song("Old Town Road (feat. Billy Ray Cyrus) [Remix]", "Lil Nas X", 157067, "old-town-road")];
  const chosen = choosePreview(
    { trackName: "Old Town Road (feat. Billy Ray Cyrus) - Remix", artistName: "Lil Nas X, Billy Ray Cyrus", durationMs: 157066 },
    results,
  );
  check("'feat.' in the title and the remix label still match", chosen === apple("old-town-road"), chosen);
}
{
  const results = [song("Crazy in Love (feat. Jay-Z)", "Beyonce", 236133, "crazy-in-love")];
  const chosen = choosePreview({ trackName: "Crazy In Love", artistName: "Beyoncé, JAY-Z", durationMs: 236133 }, results);
  check("Accents and capital letters don't matter", chosen === apple("crazy-in-love"), chosen);
}
{
  const results = [song("Don’t Stop Me Now", "Queen", 209413, "dont-stop")];
  const chosen = choosePreview({ trackName: "Don't Stop Me Now - Remastered 2011", artistName: "Queen", durationMs: 209413 }, results);
  check("Straight and curly apostrophes match", chosen === apple("dont-stop"), chosen);
}
{
  const results = [song("Mr. Brightside", "Killers", 222973, "no-the")];
  const chosen = choosePreview({ trackName: "Mr. Brightside", artistName: "The Killers", durationMs: 222973 }, results);
  check("'The' at the start of a band's name doesn't matter", chosen === apple("no-the"), chosen);
}
{
  const results = [
    song("Bohemian Rhapsody (Live Aid)", "Queen", 360000, "live"),
    song("Bohemian Rhapsody", "Queen", 354320, "studio"),
  ];
  const chosen = choosePreview({ trackName: "Bohemian Rhapsody - Remastered 2011", artistName: "Queen", durationMs: 354320 }, results);
  check("A live version loses to the studio one of the same length", chosen === apple("studio"), chosen);
}
{
  const results = [song("Intro", "The xx", 400000, "too-long")];
  const chosen = choosePreview({ trackName: "Intro", artistName: "The xx", durationMs: 127000 }, results);
  check("A song over a minute longer or shorter is a different one", chosen === null, chosen);
}
{
  const results = [{ trackName: "Mr. Brightside", artistName: "The Killers", trackTimeMillis: 222973, previewUrl: "https://example.com/brightside.m4a" }];
  const chosen = choosePreview({ trackName: "Mr. Brightside", artistName: "The Killers", durationMs: 222973 }, results);
  check("Only Apple's preview server is accepted", chosen === null, chosen);
}
{
  const results = [song("Mr. Brightside", "The Killers", 222973, "first"), song("Mr. Brightside", "The Killers", 222000, "second")];
  const chosen = choosePreview({ trackName: "Mr. Brightside", artistName: "The Killers" }, results);
  check("Without Spotify's length, the first exact match is used", chosen === apple("first"), chosen);
}
check("No results, no preview", choosePreview({ trackName: "Anything", artistName: "Anyone" }, []) === null);

console.log("\nLooking in Apple's stores (with a pretend iTunes)");
{
  const realFetch = globalThis.fetch;
  const brightside = { trackName: "Mr. Brightside", artistName: "The Killers", durationMs: 222973 };
  // A pretend iTunes that answers with `byStore[country]`, noting which stores were asked.
  const pretend = (byStore, asked) => async (url) => {
    const country = new URL(url).searchParams.get("country");
    asked.push(country);
    const results = byStore[country] ?? [];
    return new Response(JSON.stringify({ resultCount: results.length, results }), { status: 200 });
  };
  try {
    let asked = [];
    globalThis.fetch = pretend({ US: [song("Mr. Brightside", "The Killers", 222973, "us-store")] }, asked);
    let found = await findPreviewUrl(brightside);
    check("If the Australian store has no match, the US store is tried", found === apple("us-store") && asked.join() === "AU,US", asked.join());

    asked = [];
    globalThis.fetch = pretend({ AU: [song("Mr. Brightside", "The Killers", 222973, "au-store")] }, asked);
    found = await findPreviewUrl(brightside);
    check("If the Australian store has it, the US store isn't asked", found === apple("au-store") && asked.join() === "AU", asked.join());

    asked = [];
    globalThis.fetch = pretend({}, asked);
    found = await findPreviewUrl(brightside);
    check("If neither store has it, there's no preview", found === null && asked.join() === "AU,US", asked.join());

    globalThis.fetch = async () => {
      throw new Error("offline");
    };
    check("If iTunes doesn't answer, there's simply no preview", (await findPreviewUrl(brightside)) === null);
  } finally {
    globalThis.fetch = realFetch;
  }
}

if (process.argv.includes("--online")) {
  console.log("\nReal songs on iTunes (needs the internet)");
  const songs = [
    { trackName: "Mr. Brightside", artistName: "The Killers", durationMs: 222973 },
    { trackName: "Dancing Queen", artistName: "ABBA", durationMs: 230400 },
    { trackName: "Wonderwall - Remastered", artistName: "Oasis", durationMs: 258906 },
    { trackName: "One Kiss (with Dua Lipa)", artistName: "Calvin Harris, Dua Lipa", durationMs: 214846 },
    { trackName: "Bohemian Rhapsody - Remastered 2011", artistName: "Queen", durationMs: 354320 },
  ];
  for (const query of songs) {
    const url = await findPreviewUrl(query);
    check(`Finds a preview for "${query.trackName}"`, Boolean(url), "none found");
    await new Promise((resolve) => setTimeout(resolve, 3500)); // iTunes allows about 20 searches a minute
  }
}

console.log(failures === 0 ? "\nAll preview-matching checks passed." : `\n${failures} check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
