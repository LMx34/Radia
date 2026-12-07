// The preview cards' real pictures, drawn by next/og with no stand-in
// (src/features/codes/share-card/draw.tsx). Each is a 1200×630 PNG, and
// drawing never fetches anything from another service: next/og fetches
// characters its fonts lack from Google Fonts or a public emoji library,
// which would send part of a name there. (From the code-reviewer's checks,
// December 2026.)
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ImageResponse } from "next/og";
import { drawShareCard } from "@/features/codes/share-card/draw";
import { charactersIn } from "@/features/codes/share-card/font-coverage";
import { inviteHeading, type InvitePreview } from "@/features/codes/invite-preview";

// Drawing is slow the first time (next/og starts up), so each test has longer.
const SLOW = 30_000;

// Every address asked for while drawing. (The test settings undo stand-ins
// before each test, so it's put back each time.) The first drawing loads
// next/og's own drawing code from a data: address, which is inside next/og
// rather than another service, so that one is let through.
const realFetch = globalThis.fetch;
let fetched: string[] = [];
beforeEach(() => {
  fetched = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const address = input instanceof Request ? input.url : String(input);
      if (address.startsWith("data:")) return realFetch(input, init);
      fetched.push(address);
      throw new Error("no fetching while drawing");
    }),
  );
});

function pngSize(buffer: Buffer) {
  if (buffer.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function draw(invite: InvitePreview | "site", cacheControl?: string) {
  const response = await drawShareCard(invite === "site" ? { cacheControl } : { heading: inviteHeading(invite), cacheControl });
  return { response, buffer: Buffer.from(await response.arrayBuffer()) };
}

describe("the preview cards' pictures", () => {
  const cases: [string, InvitePreview | "site"][] = [
    ["the site's own", "site"],
    ["the general invitation", null],
    ["a friend's", { kind: "person", name: "Sam" }],
    ["a group's", { kind: "group", name: "Sunday Club" }],
    ["30 wide letters", { kind: "group", name: "W".repeat(30) }],
    ["accents, typed both ways", { kind: "person", name: "Nguyễn Zoë Amélie" }],
    ["emoji", { kind: "group", name: "Sunday 🎶 Club \u{1F469}\u{1F3FD}‍\u{1F3A4} 🇬🇧" }],
    ["another alphabet", { kind: "person", name: "Ольга 李小龙" }],
  ];
  for (const [label, invite] of cases) {
    it(
      `${label}: a 1200×630 PNG, drawn without fetching anything`,
      async () => {
        const { response, buffer } = await draw(invite);
        expect(response.headers.get("content-type")).toBe("image/png");
        expect(pngSize(buffer)).toEqual({ width: 1200, height: 630 });
        expect(fetched).toEqual([]);
      },
      SLOW,
    );
  }

  it(
    "draws a name with emoji the same as the name without them",
    async () => {
      const withEmoji = await draw({ kind: "group", name: "Sunday 🎶 Club" });
      const without = await draw({ kind: "group", name: "Sunday Club" });
      expect(withEmoji.buffer.equals(without.buffer)).toBe(true);
    },
    SLOW,
  );

  it(
    "sends the cache header it's asked to",
    async () => {
      const { response } = await draw({ kind: "person", name: "Sam" }, "public, s-maxage=1");
      expect(response.headers.get("cache-control")).toBe("public, s-maxage=1");
    },
    SLOW,
  );

  // Shows the checks above can fail: next/og on its own does fetch emoji and
  // Chinese it has no font for.
  it(
    "would notice: next/og on its own fetches characters its fonts lack",
    async () => {
      const outfit = readFileSync(join(process.cwd(), "src/features/codes/share-card/Outfit-SemiBold.ttf"));
      const picture = new ImageResponse(createElement("div", { style: { display: "flex", fontSize: 40 } }, "Sam 🎶 李"), {
        width: 400,
        height: 100,
        fonts: [{ name: "Outfit", data: outfit, weight: 600, style: "normal" }],
      });
      await picture.arrayBuffer().catch(() => {
        // A refused fetch may stop the drawing; what was asked for is still noted.
      });
      expect(fetched.length).toBeGreaterThan(0);
    },
    SLOW,
  );
});

// The promise above rests on font-coverage.ts reading the font's own list of
// characters correctly: a character it wrongly said the font has would be
// fetched from elsewhere. So every character it says the heading's font has
// is drawn in a name, and nothing may be fetched, nor any name fall back to
// the general heading. (From the code-reviewer's checks, December 2026.)
describe("every character the heading's font is said to have", () => {
  const listed = charactersIn(readFileSync(join(process.cwd(), "src/features/codes/share-card/Outfit-SemiBold.ttf")));
  // Leaving out spaces (never drawn), control characters (names can't have
  // them), lone accent marks, and emoji and their pieces (left out of names).
  const LEFT_OUT =
    /[\s\p{Cc}\p{M}\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}‍︎️⃣\u{E0020}-\u{E007F}]/u;
  const characters = [...listed].map((code) => String.fromCodePoint(code)).filter((character) => !LEFT_OUT.test(character));

  it(
    `draws all ${characters.length} of them in names, without fetching anything`,
    async () => {
      const general = (await draw(null)).buffer;
      const fellBack: string[] = [];
      for (let at = 0; at < characters.length; at += 20) {
        const name = `A${characters.slice(at, at + 20).join("")}`;
        const { buffer } = await draw({ kind: "group", name });
        if (buffer.equals(general)) fellBack.push(name);
      }
      expect(characters.length).toBeGreaterThan(200);
      expect(fetched).toEqual([]);
      expect(fellBack).toEqual([]);
    },
    120_000,
  );
});
