// The password reset email (supabase/templates/recovery.html) and its entry
// in supabase/config.jsonc: where its link goes, that it's self-contained
// for email apps, its words and its Mauve dusk look.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const projectFile = (path: string) => fileURLToPath(new URL(`../../../../${path}`, import.meta.url));
const read = (path: string) => (existsSync(projectFile(path)) ? readFileSync(projectFile(path), "utf8") : "");

const template = () => read("supabase/templates/recovery.html");

// The words a reader sees: no tags, styles or comments, entities decoded.
function visibleText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(style|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&rsquo;|&#8217;|&#x2019;/gi, "’")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

// config.jsonc without its comments (leaving "//" inside strings alone).
function readConfig(): Record<string, unknown> {
  const source = read("supabase/config.jsonc");
  let out = "";
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (char === '"') {
      let end = i + 1;
      while (end < source.length && source[end] !== '"') end += source[end] === "\\" ? 2 : 1;
      out += source.slice(i, end + 1);
      i = end;
    } else if (char === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
      out += "\n";
    } else if (char === "/" && source[i + 1] === "*") {
      i = source.indexOf("*/", i + 2) + 1;
    } else {
      out += char;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

// The template's link: {{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery
// (with "&" written plainly or as "&amp;", and any spacing inside the braces).
const RECOVERY_LINK = /\{\{\s*\.RedirectTo\s*\}\}\?token_hash=\{\{\s*\.TokenHash\s*\}\}&(?:amp;)?type=recovery/;

function hrefs(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*\bhref\s*=\s*"([^"]*)"/gi)].map(([, href]) => href);
}

// Relative luminance (WCAG) of a #rrggbb colour.
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function backgrounds(html: string): string[] {
  const fromStyles = [...html.matchAll(/background(?:-color)?\s*:\s*(#[0-9a-f]{6})\b/gi)].map(([, hex]) => hex.toLowerCase());
  const fromAttributes = [...html.matchAll(/bgcolor\s*=\s*"(#[0-9a-f]{6})"/gi)].map(([, hex]) => hex.toLowerCase());
  return [...fromStyles, ...fromAttributes];
}

const LILAC = "#d0c0ee";

describe("the recovery email's link", () => {
  it("sends both the button and a plain fallback link to this site's /reset-password with the token hash", () => {
    const links = hrefs(template()).filter((href) => RECOVERY_LINK.test(href));
    expect(links.length).toBeGreaterThanOrEqual(2);
  });

  it("never uses Supabase's ConfirmationURL", () => {
    const html = template();
    expect(html).toMatch(RECOVERY_LINK);
    expect(html).not.toContain("ConfirmationURL");
  });
});

describe("the recovery email's make-up", () => {
  it("is a self-contained HTML file: no external stylesheets, scripts or web fonts", () => {
    const html = template();
    expect(html).toMatch(/<html\b/i);
    expect(html).not.toMatch(/<link\b/i);
    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toMatch(/@import\b/i);
    expect(html).not.toMatch(/@font-face\b/i);
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/i);
  });

  it("is laid out with tables and inline styles", () => {
    const html = template();
    expect(html).toMatch(/<table\b/i);
    expect(html).toMatch(/\bstyle\s*=\s*"/i);
  });

  it("falls back to system fonts", () => {
    expect(template()).toMatch(/font-family\s*:[^;"]*\b(sans-serif|system-ui|-apple-system)\b/i);
  });

  it("sets color-scheme, so email apps' dark modes don't invert it badly", () => {
    expect(template()).toMatch(/color-scheme/i);
  });

  it("is readable at phone width", () => {
    const html = template();
    expect(html).toMatch(/<meta\b[^>]*name\s*=\s*"viewport"[^>]*width=device-width/i);
    expect(html).toMatch(/max-width\s*:\s*\d+px/i);
  });
});

describe("the recovery email's look (Mauve dusk)", () => {
  it("has a near-black background", () => {
    const dark = backgrounds(template()).filter((hex) => luminance(hex) < 0.02);
    expect(dark.length).toBeGreaterThan(0);
  });

  it("has one lilac button", () => {
    const html = template();
    const lilacBackgrounds = backgrounds(html).filter((hex) => hex === LILAC);
    expect(lilacBackgrounds.length).toBeGreaterThan(0);
    // One button: the button's link plus the plain fallback, and no more
    // links styled as buttons in lilac.
    const lilacLinks = [...html.matchAll(/<a\b[^>]*style\s*=\s*"[^"]*background(?:-color)?\s*:\s*#d0c0ee/gi)];
    expect(lilacLinks.length).toBeLessThanOrEqual(1);
  });

  it("shows “Radia” as the wordmark", () => {
    expect(visibleText(template())).toMatch(/\bRadia\b/);
  });

  it("keeps its text at a contrast of at least 4.5:1 against the background it sits on", () => {
    const html = template();
    const darkest = backgrounds(html).sort((a, b) => luminance(a) - luminance(b))[0];
    expect(darkest).toBeDefined();
    const contrast = (a: string, b: string) => {
      const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (light + 0.05) / (dark + 0.05);
    };
    // Every text colour must read against the dark background or, for the
    // button's own words, against lilac.
    const textColours = [...html.matchAll(/(?<![-\w])color\s*:\s*(#[0-9a-f]{6})\b/gi)].map(([, hex]) => hex.toLowerCase());
    expect(textColours.length).toBeGreaterThan(0);
    for (const hex of textColours) {
      const best = Math.max(contrast(hex, darkest ?? "#000000"), contrast(hex, LILAC));
      expect(best, hex).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("the recovery email's words", () => {
  it("says what the link does: resetting their Radia password", () => {
    expect(visibleText(template())).toMatch(/reset your( Radia)? password|choose a new password/i);
  });

  it("says the link works for an hour", () => {
    expect(visibleText(template())).toMatch(/\bhour\b/i);
  });

  it("says they can ignore the email if they didn't ask for it", () => {
    const text = visibleText(template());
    expect(text).toMatch(/didn[’']t ask|did not ask/i);
    expect(text).toMatch(/\bignore\b/i);
  });

  it("is in British English", () => {
    const text = visibleText(template());
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toMatch(/\b(color|colors|favorite|center|canceled|organize|personalize|authorize|recognize)\b/i);
  });
});

describe("supabase/config.jsonc", () => {
  it("uses the template for recovery emails, with the subject “Reset your Radia password”", () => {
    const auth = readConfig().auth as { email?: { template?: Record<string, { subject?: string; content_path?: string }> } };
    const recovery = auth?.email?.template?.recovery;
    expect(recovery?.subject).toBe("Reset your Radia password");
    expect(recovery?.content_path ?? "").toMatch(/^(\.\/)?supabase\/templates\/recovery\.html$/);
  });
});
