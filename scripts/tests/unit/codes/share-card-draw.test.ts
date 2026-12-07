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

async function lettersDrawnFor(name: string) {
  const picture = (await drawShareCard({ heading: inviteHeading({ kind: "person", name }) })) as unknown as {
    layout: ReactElement;
  };
  return textsIn(picture.layout);
}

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
});
