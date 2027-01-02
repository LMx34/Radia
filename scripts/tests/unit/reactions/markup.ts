// Comparing drawn likes and comments with the outlines in ./expected, taken
// before posts and the Midweek Mix shared their code: one element a line,
// with each class list as a set and attributes in alphabetical order (see
// ../admin/outline.ts). IDs React makes up depend on how the components are
// arranged, which nobody sees, so they're numbered in the order they appear.
// The <link>s React adds in front for loading pictures sooner are left out.
import { readFileSync } from "node:fs";
import { expect } from "vitest";
import { outline, parse, plainTimes, type Node } from "../admin/outline";

// React's own IDs ("_R_1_"), and the hooks kit's ("id-rootPostCard-0").
const MADE_UP = /_[rR]_\w*?_(?!\w)|\bid-[A-Za-z0-9]*-\d+/g;

export function outlineOf(drawn: string | Node): string {
  const tree = typeof drawn === "string" ? parse(drawn) : drawn;
  const children = tree.children.filter((child) => typeof child === "string" || child.tag !== "link");
  const lines = plainTimes(outline({ ...tree, children }));
  const names = new Map<string, string>();
  return lines.replace(MADE_UP, (id) => {
    if (!names.has(id)) names.set(id, `made-up-${names.size + 1}`);
    return names.get(id)!;
  });
}

// The same markup with each comment and each person in a "Likes" sheet left
// empty: for outlines where who's in them, and where they lead, is checked by
// other tests (the Midweek Mix's stories).
export function withoutPeople(drawn: string | Node): Node {
  const tree = typeof drawn === "string" ? parse(drawn) : drawn;
  const isPeople = ({ attributes }: Node) => "data-comment" in attributes || "data-likers" in attributes;
  return { ...tree, children: isPeople(tree) ? [] : tree.children.map((child) => (typeof child === "string" ? child : withoutPeople(child))) };
}

export function expectMarkup(name: string, drawn: string | Node) {
  const file = new URL(`./expected/${name}.txt`, import.meta.url);
  expect(outlineOf(drawn)).toBe(readFileSync(file, "utf8").replaceAll("\r\n", "\n").trimEnd());
}
