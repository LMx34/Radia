// Your profile photo (or letter) in Home's new header is enlarged to 48 by
// 48px: Avatar's `homeHeader` size (src/components/avatar.tsx).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Avatar } from "@/components/avatar";

const attrsOf = (markup: string, tag: string) => {
  const found = new RegExp(`<${tag}((?:\\s+[\\w:.-]+(?:="[^"]*")?)*)\\s*/?>`).exec(markup);
  return found ? Object.fromEntries([...found[1].matchAll(/([\w:.-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value])) : undefined;
};

describe("your avatar in Home's header", () => {
  it("is a 48 by 48 photo when you have one", () => {
    const markup = renderToStaticMarkup(
      createElement(Avatar, { name: "Sam", photo: "11111111-1111-4111-8111-111111111111/photo.jpg", size: "homeHeader", own: true }),
    );
    const img = attrsOf(markup, "img");
    expect(img).toBeDefined();
    expect(img?.width).toBe("48");
    expect(img?.height).toBe("48");
  });

  it("is a 48px letter (size-12) when you have no photo", () => {
    const markup = renderToStaticMarkup(createElement(Avatar, { name: "Sam", size: "homeHeader", own: true }));
    const letter = attrsOf(markup, "span");
    expect(letter).toBeDefined();
    expect((letter?.class ?? "").split(/\s+/)).toContain("size-12");
    expect(markup).toContain(">S</span>");
  });
});
