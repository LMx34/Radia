// The log-in page's "Forgot your password?" link (src/app/(auth)/login),
// rendered to markup.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

async function loginMarkup(): Promise<string> {
  const { default: LoginPage } = await import("@/app/(auth)/login/page");
  const page = LoginPage({ searchParams: Promise.resolve({}) } as Parameters<typeof LoginPage>[0]);
  return renderToStaticMarkup(createElement(() => page));
}

describe("the log-in page", () => {
  it("has a “Forgot your password?” link to /forgot-password", async () => {
    const markup = await loginMarkup();
    const links = [...markup.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(([, href, text]) => ({
      href,
      text: text.replace(/<[^>]+>/g, "").trim(),
    }));
    expect(links).toContainEqual({ href: "/forgot-password", text: "Forgot your password?" });
  });

  it("puts the link near the password field: after the email field, inside the log-in card rather than at the foot of the page", async () => {
    const markup = await loginMarkup();
    const email = markup.search(/<input\b[^>]*name="email"/);
    const link = markup.indexOf('href="/forgot-password"');
    const foot = markup.indexOf("New here?");
    expect(email).toBeGreaterThan(-1);
    expect(link).toBeGreaterThan(email);
    expect(link).toBeLessThan(foot);
  });
});
