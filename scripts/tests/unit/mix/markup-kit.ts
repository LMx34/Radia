// Shared by the tests for seeing the Midweek Mix before you answer: reading
// rendered markup (as panel.test.ts does), by tag, data-part and words.

export type Tag = { name: string; attrs: Record<string, string>; start: number; end: number; selfClosing: boolean };

export const decode = (text: string) =>
  text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

// Every opening tag in the markup, with its attributes, in order.
export function tagsOf(markup: string): Tag[] {
  const found: Tag[] = [];
  const opening = /<([a-zA-Z][\w-]*)((?:\s+[\w:.-]+(?:="[^"]*")?)*)\s*(\/?)>/g;
  for (let match = opening.exec(markup); match; match = opening.exec(markup)) {
    const attrs = Object.fromEntries([...match[2].matchAll(/([\w:.-]+)="([^"]*)"/g)].map(([, key, value]) => [key, decode(value)]));
    found.push({ name: match[1], attrs, start: match.index, end: opening.lastIndex, selfClosing: match[3] === "/" });
  }
  return found;
}

export const classesOf = (tag: Tag) => (tag.attrs.class ?? "").split(/\s+/).filter(Boolean);

// Where an element's closing tag starts (its own end if it has none).
export function closeOf(markup: string, tag: Tag): number {
  if (tag.selfClosing) return tag.end;
  const pattern = new RegExp(`<${tag.name}(?=[\\s/>])[^>]*?(/?)>|</${tag.name}>`, "g");
  pattern.lastIndex = tag.end;
  let depth = 1;
  for (let match = pattern.exec(markup); match; match = pattern.exec(markup)) {
    if (match[0].startsWith("</")) {
      depth -= 1;
      if (depth === 0) return match.index;
    } else if (match[1] !== "/") {
      depth += 1;
    }
  }
  return tag.end;
}

// The words in some markup, as read: tags become spaces, spaces collapse.
export const words = (markup: string) =>
  decode(markup.replace(/<!--[\s\S]*?-->/g, "").replace(/<(style|script)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

export const insideOf = (markup: string, tag: Tag) => markup.slice(tag.end, closeOf(markup, tag));
export const textOf = (markup: string, tag: Tag) => words(insideOf(markup, tag));
export const part = (markup: string, name: string) => tagsOf(markup).filter((tag) => tag.attrs["data-part"] === name);

// The markup without anything hidden (the hidden attribute, or Tailwind's
// "hidden" class), so a view kept ready out of sight doesn't count as shown.
export function visible(markup: string): string {
  const hidden = tagsOf(markup).find(
    (tag) => /\shidden(=""|[\s/>])/.test(markup.slice(tag.start, tag.end).replace(/="[^"]+"/g, '="x"')) || classesOf(tag).includes("hidden"),
  );
  if (!hidden) return markup;
  const close = closeOf(markup, hidden);
  const end = close === hidden.end ? close : markup.indexOf(">", close) + 1;
  return visible(markup.slice(0, hidden.start) + markup.slice(end));
}

// Which view the panel shows: the first data-view in the markup.
export const viewOf = (markup: string) => tagsOf(markup).find((tag) => "data-view" in tag.attrs)?.attrs["data-view"];

// The search's own parts, by what each is.
export const searchBoxes = (markup: string) => tagsOf(markup).filter((tag) => tag.name === "input" && tag.attrs.type === "search");
export const captionBoxes = (markup: string) => tagsOf(markup).filter((tag) => tag.name === "textarea" && tag.attrs.name === "caption");

// "Answer 3 of 4" and whose answer it is, if the player is showing.
export function story(markup: string): { place: string; name: string } | null {
  if (part(markup, "player").length === 0) return null;
  const place = markup.match(/aria-label="(Answer \d+ of \d+)"/)?.[1] ?? "";
  const name = markup.match(/<span class="font-semibold">([^<]*)<\/span>/)?.[1] ?? "";
  return { place, name };
}
