// What the preview card's picture is asked to draw
// (src/features/codes/share-card/draw.tsx). next/og is swapped for a stand-in
// that keeps the layout it's given, so nothing is drawn here.
import { describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";
import { drawShareCard } from "@/features/codes/share-card/draw";
import { inviteHeading } from "@/features/codes/invite-preview";

vi.mock("next/og", () => ({
  ImageResponse: class {
    constructor(public layout: ReactElement) {}
  },
}));

// Every piece of text in the layout, with its components filled in.
function textsIn(node: ReactNode): string[] {
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(textsIn);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const element = node as ReactElement<{ children?: ReactNode }>;
  if (typeof element.type === "function") {
    return textsIn((element.type as (props: unknown) => ReactNode)(element.props));
  }
  return textsIn(element.props.children);
}

async function lettersDrawnFor(name: string, kind: "person" | "group" = "person") {
  const picture = (await drawShareCard({ heading: inviteHeading({ kind, name }) })) as unknown as {
    layout: ReactElement;
  };
  return textsIn(picture.layout);
}

// Everything drawn, run together ("Radia", then the heading letter by letter).
async function drawnFor(name: string, kind: "person" | "group" = "person") {
  return (await lettersDrawnFor(name, kind)).join("");
}

const GENERAL = "You’vebeeninvitedtoRadia";
const EMOJI_LEFTOVERS = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}‍️⃣]/u;

describe("the preview card's picture", () => {
  it("draws the name a letter at a time", async () => {
    const texts = await lettersDrawnFor("Zoë");
    expect(texts).toEqual(expect.arrayContaining(["Z", "o", "ë"]));
  });

  it("draws an accent typed as its own mark (e + ¨) on its letter, as one character", async () => {
    const texts = await lettersDrawnFor("Zoë");
    expect(texts).toContain("ë");
    expect(texts.join("")).not.toContain("̈");
  });

  it("leaves emoji out of a name and keeps the rest of it", async () => {
    const drawn = await drawnFor("Sunday 🎶 Club 🇬🇧", "group");
    expect(drawn).toContain("JoinSundayClubonRadia");
    expect(drawn).not.toMatch(EMOJI_LEFTOVERS);
  });

  it("leaves out emoji made of several characters: skin tones, joined emoji, keycaps and hearts", async () => {
    const drawn = await drawnFor("Zoë \u{1F469}\u{1F3FD}‍\u{1F3A4} #️⃣ ❤️");
    expect(drawn).toContain("Zoëinvitedyou");
    expect(drawn).not.toContain("#");
    expect(drawn).not.toMatch(EMOJI_LEFTOVERS);
  });

  it("gives the general heading when a name is only emoji", async () => {
    const drawn = await drawnFor("🎶🎶", "group");
    expect(drawn).toContain(GENERAL);
    expect(drawn).not.toMatch(EMOJI_LEFTOVERS);
  });

  it("still gives the general heading for a name in another alphabet, emoji or not", async () => {
    expect(await drawnFor("Zoë 🎧 李小龙")).toContain(GENERAL);
    expect(await drawnFor("Дмитрий")).toContain(GENERAL);
  });
});
