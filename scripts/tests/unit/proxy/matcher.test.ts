// Which requests the login gate (src/proxy.ts) runs for, using Next.js's own
// matching. Anything it skips must check the login itself.
import { describe, expect, it } from "vitest";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config } from "@/proxy";

const runsFor = (url: string) => unstable_doesMiddlewareMatch({ config, url });

describe("the proxy's matcher", () => {
  it("runs for app pages, invite links and API routes", () => {
    for (const url of ["/", "/feed", "/people/abc", "/add/K7MP3QXR", "/login", "/api/search?q=x", "/api/people"]) {
      expect(runsFor(url), url).toBe(true);
    }
  });

  it("skips Next.js internals, images, the app manifest and the service worker", () => {
    for (const url of ["/_next/static/chunk.js", "/_next/image?url=x", "/favicon.ico", "/manifest.webmanifest", "/sw.js", "/icon.png"]) {
      expect(runsFor(url), url).toBe(false);
    }
  });

  it("skips profile photos (they end in .jpg), so that route checks the login itself", () => {
    // See scripts/tests/unit/api/avatars.test.ts for that check.
    expect(runsFor("/api/avatars/3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12/3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12.jpg")).toBe(false);
  });
});
