// How answers are shown (AgentText in src/features/agents/markdown.tsx):
// formatted, with no images, and no links but to Radia's own repository. What
// Claude writes can repeat other people's words, so it's never trusted.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentText } from "@/features/agents/markdown";
import { all, parse, rowsOf, wordsOf } from "../admin/outline";

const show = (text: string) => parse(renderToStaticMarkup(createElement(AgentText, { text })));
const REPO = "https://github.com/LMx34/Radia";

describe("formatting", () => {
  it("shows headings, lists, bold and code", () => {
    const page = show("## Retention\n\nIt's **going up**.\n\n- one\n- two\n\n1. first\n\nUse `picked_on`.\n\n```\nselect 1\n```");
    expect(all(page, (node) => /^h[1-6]$/.test(node.tag)).map(wordsOf)).toEqual(["Retention"]);
    expect(all(page, "strong").map(wordsOf)).toEqual(["going up"]);
    expect(all(page, "li").map(wordsOf)).toEqual(["one", "two", "first"]);
    expect(all(page, "ul")).toHaveLength(1);
    expect(all(page, "ol")).toHaveLength(1);
    expect(all(page, "code").map(wordsOf)).toEqual(["picked_on", "select 1"]);
    expect(wordsOf(page)).not.toMatch(/[#*`]/);
  });

  it("shows tables", () => {
    const [table] = all(show("| Week | Picks |\n|---|---|\n| 3 Jan | 12 |"), "table");
    expect(table && rowsOf(table).map((row) => row.map(wordsOf))).toEqual([["Week", "Picks"], ["3 Jan", "12"]]);
  });
});

describe("links", () => {
  it.each([`${REPO}/pull/130`, REPO, `${REPO}/blob/main/README.md#setup`])("work to Radia's repository (%s)", (address) => {
    const links = all(show(`See [the change](${address}).`), "a");
    expect(links.map((link) => [link.attributes.href, wordsOf(link)])).toEqual([[address, "the change"]]);
  });

  it.each([
    "https://example.com/",
    "https://github.com/LMx34/Radia-copy",
    "https://github.com/LMx34/Other",
    "https://github.com/someone/Radia",
    "https://github.com/LMx34/Radia/../../someone/else",
    "https://github.com/LMx34/Radia/%2e%2e/Other",
    "https://github.com.example.com/LMx34/Radia",
    "https://github.com@example.com/LMx34/Radia",
    "https://example.com/?to=https://github.com/LMx34/Radia",
    "http://github.com:8080/LMx34/Radia",
    "//example.com/LMx34/Radia",
    "/admin/users",
    "javascript:alert(1)",
    "data:text/html,hello",
    "mailto:someone@example.com",
  ])("to anywhere else are plain text (%s)", (address) => {
    const page = show(`See [these words](${address}) here.`);
    expect(wordsOf(page)).toContain("these words");
    expect(all(page, "a")).toEqual([]);
  });

  it("are plain text when the address is written out, or is a footnote's", () => {
    const page = show("Go to https://example.com/page or www.example.com or <https://example.org> or someone@example.com.[^1]\n\n[^1]: A note");
    expect(wordsOf(page)).toContain("https://example.com/page");
    expect(all(page, "a")).toEqual([]);
  });
});

describe("images and HTML", () => {
  it("never loads an image, from anywhere", () => {
    const page = show(`Before ![a chart](https://example.com/spy.png?q=secret) ![ours](${REPO}/raw/main/logo.png) ![ref][pic] after\n\n[pic]: https://example.com/other.png`);
    expect(wordsOf(page)).toMatch(/Before[\s\S]*after/);
    expect(all(page, (node) => ["img", "picture", "source", "svg", "image"].includes(node.tag) || "src" in node.attributes || "style" in node.attributes)).toEqual([]);
  });

  it("never runs HTML", () => {
    const page = show('Before\n\n<script>alert(1)</script>\n\n<img src="https://example.com/spy.png" onerror="alert(1)">\n\n<iframe src="https://example.com"></iframe>\n\n<a href="https://example.com">there</a>\n\nafter');
    expect(wordsOf(page)).toMatch(/Before[\s\S]*after/);
    expect(all(page, (node) => ["script", "img", "iframe", "a"].includes(node.tag))).toEqual([]);
  });
});
