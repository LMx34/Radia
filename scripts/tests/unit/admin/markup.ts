// Reading rendered admin pages in tests: each element's words, so a test can
// ask for "the legend row for Maybe later" without fixing which tags are used.
type Element = { tag: string; attributes: string; html: string };

const VOID = new Set(["area", "br", "col", "hr", "img", "input", "link", "meta", "wbr"]);

// Every element in the markup, outermost first.
function elements(markup: string): Element[] {
  const found: Element[] = [];
  const open: { tag: string; attributes: string; start: number; index: number }[] = [];
  for (const tag of markup.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|[^">])*?)(\/?)>/g)) {
    const [whole, closing, name, attributes, selfClosing] = tag;
    if (closing) {
      const from = open.findLastIndex((one) => one.tag === name);
      if (from === -1) continue;
      const opened = open.splice(from)[0];
      found[opened.index] = { tag: name, attributes: opened.attributes, html: markup.slice(opened.start, tag.index + whole.length) };
    } else if (!selfClosing && !VOID.has(name)) {
      open.push({ tag: name, attributes, start: tag.index, index: found.length });
      found.push({ tag: name, attributes, html: "" });
    }
  }
  return found;
}

export const textOf = (html: string) =>
  html
    .replace(/<(script|style|template)[\s\S]*?<\/\1>/g, " ")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

// The markup without what only screen readers get (class "sr-only").
export function visible(markup: string): string {
  return elements(markup)
    .filter((element) => /class="[^"]*(?<![\w:-])sr-only(?![\w-])/.test(element.attributes))
    .reduce((rest, element) => rest.replace(element.html, ""), markup);
}

// Each <section> (a panel or a card), as words.
export const sections = (markup: string) => elements(markup).filter((one) => one.tag === "section").map((one) => textOf(one.html));

// The words of the largest element about `label` alone: the ones naming none
// of `others`. For a legend or a table, that's the label's own row.
export function rowFor(markup: string, label: string, others: string[]): string {
  const rows = elements(markup)
    .map((one) => textOf(one.html))
    .filter((text) => text.includes(label) && !others.some((other) => other !== label && text.includes(other)));
  return rows.sort((one, other) => other.length - one.length)[0] ?? "";
}
