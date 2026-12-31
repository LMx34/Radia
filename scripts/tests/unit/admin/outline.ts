// Reading rendered markup in the admin centre's tests: as a tree a test can
// ask questions of, and as an outline that's the same for the same markup.
// In both, a class list is a set (sorted, without repeats) and attributes are
// in alphabetical order, as neither order changes what anyone sees.
export type Node = { tag: string; attributes: Record<string, string>; children: (Node | string)[] };

const VOID = new Set(["br", "col", "hr", "img", "input", "link", "meta", "wbr"]);

const decode = (text: string) =>
  text
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

function attributesOf(source: string): Record<string, string> {
  const found = [...source.matchAll(/([^\s="]+)(?:="([^"]*)")?/g)].map(([, name, value = ""]) => [name, decode(value)] as const);
  const tidy = found.flatMap(([name, value]): (readonly [string, string])[] => {
    if (name !== "class") return [[name, value]];
    const classes = [...new Set(value.split(/\s+/).filter(Boolean))].sort();
    return classes.length ? [[name, classes.join(" ")]] : [];
  });
  return Object.fromEntries(tidy.sort(([a], [b]) => (a < b ? -1 : 1)));
}

// The markup as a tree, under one node with no tag.
export function parse(markup: string): Node {
  const root: Node = { tag: "", attributes: {}, children: [] };
  const open = [root];
  const addText = (text: string) => {
    if (!text) return;
    const { children } = open[open.length - 1];
    const before = children[children.length - 1];
    // React splits a text into several with comments; people see one.
    if (typeof before === "string") children[children.length - 1] = before + decode(text);
    else children.push(decode(text));
  };
  const source = markup.replace(/<!--[\s\S]*?-->/g, "");
  let at = 0;
  for (const match of source.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|[^">])*?)(\/?)>/g)) {
    addText(source.slice(at, match.index));
    at = match.index + match[0].length;
    const [, closing, tag, attributes, selfClosing] = match;
    if (closing) {
      const closed = open.pop();
      if (closed?.tag !== tag) throw new Error(`Test set-up: </${tag}> closes <${closed?.tag}>.`);
      continue;
    }
    const node: Node = { tag, attributes: attributesOf(attributes), children: [] };
    open[open.length - 1].children.push(node);
    if (!selfClosing && !VOID.has(tag)) open.push(node);
  }
  addText(source.slice(at));
  if (open.length !== 1) throw new Error(`Test set-up: <${open[open.length - 1].tag}> is never closed.`);
  return root;
}

// Every element under a node passing `test`, in the order they're written.
export function all(node: Node, test: string | ((node: Node) => boolean)): Node[] {
  const passes = typeof test === "string" ? (one: Node) => one.tag === test : test;
  return node.children.flatMap((child) => (typeof child === "string" ? [] : [...(passes(child) ? [child] : []), ...all(child, passes)]));
}

export const hasClass = (node: Node, name: string) => (node.attributes.class ?? "").split(" ").includes(name);

// A node's words, as they'd be read: elements that sit apart have a space
// between them.
export function wordsOf(node: Node | string): string {
  const read = (one: Node | string): string => (typeof one === "string" ? one : ` ${one.children.map(read).join("")} `);
  return read(node).replace(/\s+/g, " ").trim();
}

// Every separate piece of text under a node.
export function textsOf(node: Node): string[] {
  return node.children.flatMap((child) => (typeof child === "string" ? (child.trim() ? [child.trim()] : []) : textsOf(child)));
}

// A table's rows (its headings included), each a list of its cells.
export const rowsOf = (table: Node) => all(table, "tr").map((row) => all(row, (one) => one.tag === "th" || one.tag === "td"));

// Each body row of a table as { heading: words }, matched by position.
export function recordsOf(table: Node): Record<string, string>[] {
  const [headings, ...rows] = rowsOf(table).map((cells) => cells.map(wordsOf));
  return rows.map((cells) => {
    if (cells.length !== headings.length) throw new Error(`A row has ${cells.length} cells under ${headings.length} headings.`);
    return Object.fromEntries(cells.map((cell, index) => [headings[index], cell]));
  });
}

// The tables everyone sees (not the charts' ones for screen readers).
export function visibleTables(node: Node): Node[] {
  return node.children.flatMap((child) => {
    if (typeof child === "string" || hasClass(child, "sr-only")) return [];
    return child.tag === "table" ? [child] : visibleTables(child);
  });
}

// The card or panel (a <section>) with this title.
export function section(node: Node, title: string): Node {
  const found = all(node, "section").filter((one) => wordsOf(all(one, "h2")[0] ?? "") === title);
  if (found.length !== 1) throw new Error(`${found.length} sections are titled "${title}".`);
  return found[0];
}

// Node writes some times differently from one version to the next ("Tue, 0 am",
// "Tue 12 am", with odd spaces). They mean the same, so they're made the same
// before being compared.
export const plainTimes = (text: string) =>
  text
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun),? (\d+) ([ap])m\b/gi, (_, day, hour, half) => `${day}, ${hour === "0" ? 12 : hour} ${half.toLowerCase()}m`)
    .replace(/\b(\d+:\d\d) ([ap])m\b/gi, (_, time, half) => `${time} ${half.toLowerCase()}m`);

// The markup as indented lines, for comparing a whole page. What a page has a
// chart give to Recharts (see ./recharts.ts) is cut down to what the page
// itself can change: the axes' sizes and ranges, the series with their values
// and colours, the target lines and the tooltips. charts.test.ts checks the rest.
export function outline(node: Node, indent = ""): string {
  return node.children
    .flatMap((child): string[] => {
      if (typeof child === "string") return [`${indent}${JSON.stringify(child)}`];
      if (child.tag === "rc-chart") return [`${indent}[${JSON.parse(child.attributes["data-is"]).kind}]`, ...drawn(child, `${indent}  `)];
      if (child.tag.startsWith("rc-")) return [outline(child, indent)].filter(Boolean);
      const attributes = Object.entries(child.attributes).map(([name, value]) => ` ${name}=${JSON.stringify(value)}`);
      const opening = `${indent}<${child.tag}${attributes.join("")}>`;
      const [only, ...others] = child.children;
      if (typeof only === "string" && others.length === 0) return [`${opening} ${JSON.stringify(only)}`];
      return [opening, ...(child.children.length ? [outline(child, `${indent}  `)] : [])];
    })
    .join("\n");
}

const given = (node: Node) => JSON.parse(node.attributes["data-is"]);

// Some of a part's settings as "name=value", leaving out those it doesn't have.
const written = (is: Record<string, unknown>, names: string[]) =>
  names.flatMap((name) => (is[name] === undefined ? [] : [`${name}=${JSON.stringify(is[name])}`])).join(" ");

function drawn(chart: Node, indent: string): string[] {
  const axes = all(chart, "rc-axis").map(given).map((is) => `axis ${is.direction} ${written(is, ["orientation", "width", "domain", "ticks"])}`);
  const references = all(chart, "rc-reference").map(given).map((is) => `reference line ${written(is, ["x", "y", "stroke"])}`);
  const series = all(chart, "rc-series").flatMap((one) => {
    const is = given(one);
    const cells = all(one, "rc-cell").map((cell) => `  cell ${written(given(cell), ["fill", "fillOpacity"])}`);
    return [`${is.kind} ${JSON.stringify(is.name ?? "")} ${JSON.stringify(is.values)} ${written(is, ["fill", "stroke", "stackId"])}`, ...cells];
  });
  // Each row's colour, if it has one, is written before its value.
  const tooltips = all(chart, "rc-tip").map((tip) => {
    const rows = all(tip, "li").map((row) => [...all(row, "span").flatMap((one) => one.attributes.style ?? []), ...textsOf(row)].join(" "));
    return `tooltip ${JSON.stringify([...all(tip, "p").map(wordsOf), ...rows].join(" | "))}`;
  });
  return [...axes, ...references, ...series, ...tooltips].map((line) => `${indent}${line}`);
}
