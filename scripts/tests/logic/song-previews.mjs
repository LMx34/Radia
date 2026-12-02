// Checks how a Spotify song is matched to the same song on iTunes or Deezer
// (src/lib/music/matching.ts), using small saved examples, so no internet is
// needed. Asking the stores themselves (and the addresses they give) is
// checked by the unit tests in scripts/tests/unit/music/.
//
// Run it with: npm run test:previews

import { chooseMatch, splitArtists, stripExtras } from "../../../src/lib/music/matching.ts";

let failures = 0;
function check(description, passed, detail) {
  console.log(`  ${passed ? "PASS" : "FAIL"}  ${description}${!passed && detail ? ` (${detail})` : ""}`);
  if (!passed) failures += 1;
}

// An iTunes-style candidate, named so the check can say which was chosen.
const song = (title, artist, durationMs, name) => ({ title, artist, durationMs, name });
const nameOf = (chosen) => chosen?.name ?? null;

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
  const candidates = [
    song("Mr. Brightside", "The Killers", 223973, "direct-hits"),
    song("Mr. Brightside", "The Killers", 222973, "hot-fuss"),
    song("Mr. Brightside", "The Killers", 223027, "rebel-diamonds"),
  ];
  const chosen = nameOf(chooseMatch({ title: "Mr. Brightside", artists: "The Killers", durationMs: 222973 }, candidates));
  check("An exact match wins, picking the version with the same length", chosen === "hot-fuss", chosen);
}
{
  const candidates = [
    song("Dancing Queen", "Meryl Streep, Julie Walters & Christine Baranski", 244227, "mamma-mia"),
    song("Dancing Queen", "ABBA", 231844, "arrival"),
  ];
  const chosen = nameOf(chooseMatch({ title: "Dancing Queen", artists: "ABBA", durationMs: 231844 }, candidates));
  check("Covers by other artists are skipped", chosen === "arrival", chosen);
}
{
  const candidates = [song("Hallelujah", "Pentatonix", 270000, "pentatonix")];
  const chosen = nameOf(chooseMatch({ title: "Hallelujah", artists: "Jeff Buckley", durationMs: 413000 }, candidates));
  check("With no artist in common, there's no match", chosen === null, chosen);
}
{
  const candidates = [song("Wonderwall", "Oasis", 258773, "wonderwall")];
  const chosen = nameOf(chooseMatch({ title: "Wonderwall - Remastered", artists: "Oasis", durationMs: 258906 }, candidates));
  check("'Remastered' on Spotify still matches", chosen === "wonderwall", chosen);
}
{
  const candidates = [song("One Kiss", "Calvin Harris & Dua Lipa", 214847, "one-kiss")];
  const chosen = nameOf(
    chooseMatch({ title: "One Kiss (with Dua Lipa)", artists: "Calvin Harris, Dua Lipa", durationMs: 214846 }, candidates),
  );
  check("Featured artists listed differently still match", chosen === "one-kiss", chosen);
}
{
  const candidates = [song("Old Town Road (feat. Billy Ray Cyrus) [Remix]", "Lil Nas X", 157067, "old-town-road")];
  const chosen = nameOf(
    chooseMatch(
      { title: "Old Town Road (feat. Billy Ray Cyrus) - Remix", artists: "Lil Nas X, Billy Ray Cyrus", durationMs: 157066 },
      candidates,
    ),
  );
  check("'feat.' in the title and the remix label still match", chosen === "old-town-road", chosen);
}
{
  const candidates = [song("Crazy in Love (feat. Jay-Z)", "Beyonce", 236133, "crazy-in-love")];
  const chosen = nameOf(chooseMatch({ title: "Crazy In Love", artists: "Beyoncé, JAY-Z", durationMs: 236133 }, candidates));
  check("Accents and capital letters don't matter", chosen === "crazy-in-love", chosen);
}
{
  const candidates = [song("Don’t Stop Me Now", "Queen", 209413, "dont-stop")];
  const chosen = nameOf(
    chooseMatch({ title: "Don't Stop Me Now - Remastered 2011", artists: "Queen", durationMs: 209413 }, candidates),
  );
  check("Straight and curly apostrophes match", chosen === "dont-stop", chosen);
}
{
  const candidates = [song("Mr. Brightside", "Killers", 222973, "no-the")];
  const chosen = nameOf(chooseMatch({ title: "Mr. Brightside", artists: "The Killers", durationMs: 222973 }, candidates));
  check("'The' at the start of a band's name doesn't matter", chosen === "no-the", chosen);
}
{
  const candidates = [
    song("Bohemian Rhapsody (Live Aid)", "Queen", 360000, "live"),
    song("Bohemian Rhapsody", "Queen", 354320, "studio"),
  ];
  const chosen = nameOf(
    chooseMatch({ title: "Bohemian Rhapsody - Remastered 2011", artists: "Queen", durationMs: 354320 }, candidates),
  );
  check("A live version loses to the studio one of the same length", chosen === "studio", chosen);
}
{
  const candidates = [song("Intro", "The xx", 400000, "too-long")];
  const chosen = nameOf(chooseMatch({ title: "Intro", artists: "The xx", durationMs: 127000 }, candidates));
  check("A song over a minute longer or shorter is a different one", chosen === null, chosen);
}
{
  const candidates = [song("Mr. Brightside", "The Killers", 222973, "first"), song("Mr. Brightside", "The Killers", 222000, "second")];
  const chosen = nameOf(chooseMatch({ title: "Mr. Brightside", artists: "The Killers" }, candidates));
  check("Without Spotify's length, the first exact match is used", chosen === "first", chosen);
}
{
  const candidates = [song("Mr. Brightside", "The Killers", undefined, "no-length"), song("Somebody Told Me", "The Killers", 222973, "other")];
  const chosen = nameOf(chooseMatch({ title: "Mr. Brightside", artists: "The Killers", durationMs: 222973 }, candidates));
  check("A candidate with no length can still match on title and artist", chosen === "no-length", chosen);
}
{
  const candidates = [{ artist: "The Killers", durationMs: 222973, name: "no-title" }, { title: "Mr. Brightside", durationMs: 222973, name: "no-artist" }];
  const chosen = nameOf(chooseMatch({ title: "Mr. Brightside", artists: "The Killers", durationMs: 222973 }, candidates));
  check("A candidate missing its title or artist is skipped", chosen === null, chosen);
}
check("No candidates, no match", chooseMatch({ title: "Anything", artists: "Anyone" }, []) === null);
{
  const candidate = song("Mr. Brightside", "The Killers", 222973, "same-object");
  check(
    "The chosen candidate is given back as it was, with its own fields",
    chooseMatch({ title: "Mr. Brightside", artists: "The Killers", durationMs: 222973 }, [candidate]) === candidate,
  );
}

console.log("\nDeezer-shaped candidates (lengths turned from seconds into milliseconds)");
{
  // Deezer gives `duration` in seconds; the provider turns it into durationMs.
  const deezer = (id, title, artist, seconds) => ({ id, title, artist, durationMs: seconds * 1000, preview: "" });
  const candidates = [
    deezer(1, "Mr. Brightside", "The Killers", 246), // over 20s out
    deezer(2, "Mr. Brightside", "The Killers", 223),
    deezer(3, "Mr. Brightside (Karaoke Version)", "Karaoke Hits", 223),
  ];
  const chosen = chooseMatch({ title: "Mr. Brightside", artists: "The Killers", durationMs: 222973 }, candidates);
  check("The Deezer track with the same length wins", chosen?.id === 2, JSON.stringify(chosen));
}
{
  const candidates = [{ id: 7, title: "Wonderwall (Remastered)", artist: "Oasis", durationMs: 259000 }];
  const chosen = chooseMatch({ title: "Wonderwall - Remastered", artists: "Oasis", durationMs: 258906 }, candidates);
  check("A remastered Deezer title still matches Spotify's", chosen?.id === 7, JSON.stringify(chosen));
}
{
  // What an ISRC lookup gives for a recording reused on a different song.
  const candidates = [{ id: 9, title: "Somebody Told Me", artist: "The Killers", durationMs: 197000 }];
  const chosen = chooseMatch({ title: "Mr. Brightside", artists: "The Killers", durationMs: 222973 }, candidates);
  check("A Deezer track with a different title isn't accepted", chosen === null, JSON.stringify(chosen));
}
{
  const candidates = [{ id: 11, title: "Intro", artist: "The xx", durationMs: 400 * 1000 }];
  const chosen = chooseMatch({ title: "Intro", artists: "The xx", durationMs: 127000 }, candidates);
  check("A Deezer track over a minute out isn't accepted", chosen === null, JSON.stringify(chosen));
}

console.log(failures === 0 ? "\nAll song-matching checks passed." : `\n${failures} check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
