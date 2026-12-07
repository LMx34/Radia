import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { SHARE_DESCRIPTION, inviteHeading, type HeadingPart } from "@/features/codes/invite-preview";
import { canDraw, charactersIn } from "@/features/codes/share-card/font-coverage";

// The picture on a Radia link's preview card in iMessage, WhatsApp and the
// like (1200×630): the "Radia" name, an optional heading, the line about
// Radia, and the stereo, in the Mauve dusk colours. It's drawn by Next.js
// (next/og) outside the page's CSS, so the colours are written out here;
// they match the tokens in src/app/globals.css.
//
// The fonts are TrueType copies of the app's own (next/og can't read the
// web fonts the pages use), under the SIL Open Font Licence (the OFL files
// here). The stereo is docs/design/stereo-option-d.svg without its
// printing, which wouldn't have its fonts here.

export const SHARE_CARD_SIZE = { width: 1200, height: 630 };

const FILES = join(process.cwd(), "src/features/codes/share-card");

const COLOURS = {
  text: "#f5eff5",
  text2: "#d2c6d2",
  wordmark: "#e4cdd6",
  rose: "#f08aa2",
  sky: "linear-gradient(180deg, #221a24 0%, #161217 45%, #121015 100%)",
  glow: "radial-gradient(ellipse, rgba(208,192,238,0.16) 0%, rgba(208,192,238,0) 70%)",
};

// The heading's text column is about 560px wide.
const COLUMN = 560;

// Read once, as the code loads rather than while a picture is drawn. That
// way the pictures that don't change (the site's own and the general
// invitation) are drawn once, when the site is built, and served as plain
// files, so a made-up ending on their address can't have them drawn again.
const [outfit, outfitSemiBold, damion, stereo] = await Promise.all([
  readFile(join(FILES, "Outfit-Regular.ttf")),
  readFile(join(FILES, "Outfit-SemiBold.ttf")),
  readFile(join(FILES, "Damion-Regular.ttf")),
  readFile(join(FILES, "stereo.svg")),
]);

// The characters the heading's font has.
const HEADING_CHARACTERS = charactersIn(outfitSemiBold);

export async function drawShareCard({
  heading: typed,
  cacheControl,
}: {
  heading?: HeadingPart[];
  cacheControl?: string;
}): Promise<ImageResponse> {
  // An accent typed as its own mark (e + ¨) is put together with its letter
  // (ë), or next/og draws it after the letter instead of on it. Emoji are
  // left out of the name ("Sunday Club 🎶" is drawn "Sunday Club").
  const asked = typed?.map((part) => {
    const text = part.text.normalize("NFC");
    return part.name ? { ...part, text: withoutEmoji(text) } : { ...part, text };
  });
  // A name that's only emoji, or has characters these fonts don't have
  // (other alphabets), gets the general heading, so next/og never fetches
  // them from elsewhere (see font-coverage.ts). The card's title still has
  // the whole name, in the chat app's own fonts.
  const drawable = asked?.every((part) => (part.name ? part.text !== "" : true) && canDraw(part.text, HEADING_CHARACTERS));
  const heading = asked && !drawable ? inviteHeading(null) : asked;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          padding: "0 64px 0 80px",
          background: COLOURS.sky,
          fontFamily: "Outfit",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", flex: 1, paddingRight: 32 }}>
          <div
            style={{
              fontFamily: "Damion",
              fontSize: heading ? 104 : 150,
              lineHeight: 1,
              color: COLOURS.wordmark,
              marginBottom: heading ? 28 : 36,
            }}
          >
            Radia
          </div>
          {heading && <Heading parts={heading} />}
          <div style={{ fontSize: heading ? 30 : 36, lineHeight: 1.35, color: COLOURS.text2, marginTop: 24 }}>
            {SHARE_DESCRIPTION}
          </div>
        </div>
        <div style={{ display: "flex", position: "relative", width: 460, height: 403 }}>
          <div
            style={{ position: "absolute", left: -80, top: -60, width: 620, height: 520, background: COLOURS.glow }}
          />
          {/* eslint-disable-next-line @next/next/no-img-element -- drawn into the picture, not a page */}
          <img
            src={`data:image/svg+xml;base64,${stereo.toString("base64")}`}
            width={460}
            height={403}
            alt=""
          />
        </div>
      </div>
    ),
    {
      ...SHARE_CARD_SIZE,
      fonts: [
        { name: "Outfit", data: outfit, weight: 400, style: "normal" },
        { name: "Outfit", data: outfitSemiBold, weight: 600, style: "normal" },
        { name: "Damion", data: damion, weight: 400, style: "normal" },
      ],
      // Replaces next/og's own, which tells Vercel's servers not to keep it.
      headers: cacheControl ? { "cache-control": cacheControl } : undefined,
    },
  );
}

// Each word is laid out on its own and they wrap like a sentence; the name's
// words are rose. Only spaces separate words, so "Mary-Jane" stays whole.
// The size comes down for a long heading, or a wide word that would
// otherwise run into the stereo.
//
// Each letter is drawn on its own too. next/og measures a word a letter at a
// time but draws it whole, tucking pairs like "Yo", "To" and "We" together,
// so such words used to get extra room after them ("You’ve  been").
function Heading({ parts }: { parts: HeadingPart[] }) {
  const words = parts.flatMap((part) =>
    part.text
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => ({ letters: lettersOf(word), name: part.name === true })),
  );
  const length = parts.reduce((sum, part) => sum + part.text.length, 0);
  const widest = Math.max(1, ...words.map(({ letters }) => emsOf(letters)));
  const size = Math.min(length > 34 ? 50 : 60, Math.floor(COLUMN / widest));
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        columnGap: Math.round(size * 0.26),
        fontSize: size,
        fontWeight: 600,
        lineHeight: 1.12,
        letterSpacing: -0.5,
        color: COLOURS.text,
        overflow: "hidden",
      }}
    >
      {words.map(({ letters, name }, index) => (
        <div key={index} style={{ display: "flex", color: name ? COLOURS.rose : COLOURS.text }}>
          {letters.map((letter, at) => (
            <span key={at}>{letter}</span>
          ))}
        </div>
      ))}
    </div>
  );
}

// Emoji, and the pieces they're made of: keycaps (#️⃣), skin tones, the
// joiner between joined emoji, flags and the marks that make a symbol an
// emoji (❤️). A symbol the font has itself (©, ™) stays.
const KEYCAP = /[0-9#*]️?⃣/gu;
const EMOJI_PIECES = /[\p{Emoji_Modifier}\p{Regional_Indicator}‍︎️⃣\u{E0020}-\u{E007F}]/gu;

function withoutEmoji(name: string): string {
  return Array.from(name.replace(KEYCAP, ""))
    .filter((character) => !/\p{Extended_Pictographic}/u.test(character) || HEADING_CHARACTERS.has(character.codePointAt(0) ?? 0))
    .join("")
    .replace(EMOJI_PIECES, "")
    .replace(/\s+/g, " ")
    .trim();
}

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

function lettersOf(word: string): string[] {
  return Array.from(graphemes.segment(word), ({ segment }) => segment);
}

// Roughly how many ems wide a word is drawn, erring on the wide side: most
// letters about 0.7em, capitals 0.8em, and M, W, Chinese, Japanese and
// Korean characters and emoji a whole em.
const WIDE = /[MWmw@\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Extended_Pictographic}＀-￯]/u;
const CAPITAL = /\p{Lu}/u;

function emsOf(letters: string[]): number {
  return letters.reduce((sum, letter) => sum + (WIDE.test(letter) ? 1 : CAPITAL.test(letter) ? 0.8 : 0.7), 0);
}
