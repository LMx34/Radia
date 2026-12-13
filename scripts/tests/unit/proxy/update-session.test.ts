// The login gate that runs before every request (src/lib/supabase/proxy.ts):
// who may see what when logged out, where invite links go, never sending
// anyone off-site, putting the Home Screen app back where it was, and
// sending new Google accounts to confirm their name.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getRedirectUrl, getRewrittenUrl } from "next/experimental/testing/server";
import { updateSession } from "@/lib/supabase/proxy";
import { RESUME_COOKIE } from "@/features/navigation/resume";

// Stands in for Supabase's login check. `loggedIn` decides the answer, and
// `refreshed` makes it hand back a renewed login cookie, as a real refresh does.
const login = vi.hoisted(() => ({
  loggedIn: false,
  refreshed: false,
  failed: false, // Supabase answers with an error (an expired or broken login)
  // The login's app_metadata claim: an ordinary email account unless a test
  // says otherwise.
  appMetadata: { provider: "email", providers: ["email"] } as Record<string, unknown>,
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    options: {
      cookies: {
        setAll: (
          cookies: { name: string; value: string; options: object }[],
          headers: Record<string, string>,
        ) => void;
      };
    },
  ) => ({
    auth: {
      getClaims: async () => {
        if (login.refreshed) {
          options.cookies.setAll(
            [{ name: "sb-auth", value: "renewed", options: { path: "/" } }],
            { "Cache-Control": "private, no-store" },
          );
        }
        if (login.failed) return { data: null, error: { message: "Invalid JWT" } };
        return { data: login.loggedIn ? { claims: { sub: "someone", app_metadata: login.appMetadata } } : null, error: null };
      },
    },
  }),
}));

type RequestOptions = { method?: string; headers?: Record<string, string>; cookies?: Record<string, string> };

function request(path: string, { method = "GET", headers = {}, cookies = {} }: RequestOptions = {}) {
  const cookieHeader = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
  return new NextRequest(`https://radia.test${path}`, {
    method,
    headers: cookieHeader ? { ...headers, cookie: cookieHeader } : headers,
  });
}

// Where a response sends the browser, as a path with its query (or null if
// it lets the request through).
async function destination(path: string, options?: RequestOptions) {
  const response = await updateSession(request(path, options));
  const url = getRedirectUrl(response);
  if (!url) return null;
  const parsed = new URL(url);
  expect(parsed.origin, "never redirects to another site").toBe("https://radia.test");
  return parsed.pathname + parsed.search;
}

describe("logged out", () => {
  it("sends app pages to the log-in page", async () => {
    login.loggedIn = false;
    for (const path of ["/", "/feed", "/people", "/settings", "/posts/abc", "/groups/x"]) {
      expect(await destination(path), path).toBe("/login");
    }
  });

  it("answers the app's own data requests with a plain 401, not a redirect", async () => {
    login.loggedIn = false;
    for (const path of ["/api/search?q=abc", "/api/people?q=sam"]) {
      const response = await updateSession(request(path));
      expect(response.status, path).toBe(401);
      expect(await response.json()).toEqual({ error: "Please log in again." });
    }
  });

  it("sends invite links to sign-up, keeping the code", async () => {
    login.loggedIn = false;
    expect(await destination("/add/K7MP3QXR")).toBe("/signup?code=K7MP3QXR");
    expect(await destination("/join/k7mp-3qxr")).toBe("/signup?code=k7mp-3qxr");
  });

  it("treats a malformed invite link as an ordinary page", async () => {
    login.loggedIn = false;
    expect(await destination("/add/abc/extra")).toBe("/login");
    expect(await destination(`/add/${"A".repeat(21)}`)).toBe("/login");
  });

  it("lets the log-in and sign-up pages and the notification timer through", async () => {
    login.loggedIn = false;
    expect(await destination("/login")).toBeNull();
    expect(await destination("/signup?code=K7MP3QXR")).toBeNull();
    const timer = await updateSession(request("/api/notifications/scheduled", { method: "POST" }));
    expect(timer.status).toBe(200);
    expect(getRedirectUrl(timer)).toBeNull();
    // The announcement's address checks its own password.
    const announcement = await updateSession(request("/api/notifications/announcement", { method: "POST" }));
    expect(announcement.status).toBe(200);
    expect(getRedirectUrl(announcement)).toBeNull();
  });

  it("doesn't treat pages that only start with a public name as public", async () => {
    login.loggedIn = false;
    expect(await destination("/loginx")).toBe("/login");
    expect(await destination("/signups")).toBe("/login");
    const notTheTimer = await updateSession(request("/api/notifications/scheduled-other", { method: "POST" }));
    expect(notTheTimer.status).toBe(401);
  });
});

describe("when the login check fails", () => {
  it("treats the visitor as logged out", async () => {
    login.loggedIn = true;
    login.failed = true;
    try {
      expect(await destination("/feed")).toBe("/login");
      expect((await updateSession(request("/api/search?q=abc"))).status).toBe(401);
    } finally {
      login.failed = false;
    }
  });
});

describe("logged out, changing things", () => {
  it("redirects a form sent to an app page (a server action) instead of running it", async () => {
    login.loggedIn = false;
    expect(await destination("/pick", { method: "POST", headers: { "next-action": "abc123" } })).toBe("/login");
  });
});

describe("logged in", () => {
  it("lets app pages through", async () => {
    login.loggedIn = true;
    for (const path of ["/feed", "/people", "/add/K7MP3QXR", "/api/search?q=abc"]) {
      expect(await destination(path), path).toBeNull();
    }
  });

  it("sends the log-in and sign-up pages to Home", async () => {
    login.loggedIn = true;
    expect(await destination("/login")).toBe("/");
    expect(await destination("/signup")).toBe("/");
  });

  it("sends a log-in link carrying an invite to that invite", async () => {
    login.loggedIn = true;
    expect(await destination("/login?next=/join/K7MP3QXR")).toBe("/join/K7MP3QXR");
    expect(await destination("/login?next=/add/K7MP3QXR")).toBe("/add/K7MP3QXR");
  });

  it("never follows a `next` that isn't an invite link", async () => {
    login.loggedIn = true;
    for (const next of ["//evil.example", "https://evil.example/add/X", "/settings", "/add/../settings", "/add/X?y=1"]) {
      expect(await destination(`/login?next=${encodeURIComponent(next)}`), next).toBe("/");
    }
  });

  it("sends a sign-up link carrying a code to that invite, with the code tidied", async () => {
    login.loggedIn = true;
    expect(await destination("/signup?code=k7mp-3qxr")).toBe("/add/K7MP3QXR");
    expect(await destination("/signup?code=nope")).toBe("/");
  });
});

describe("putting the Home Screen app back where it was", () => {
  const wholePage = { "sec-fetch-dest": "document" };
  const note = (path: string) => ({ [RESUME_COOKIE]: encodeURIComponent(path) });

  it("goes back to the noted page when Home opens as a whole page", async () => {
    login.loggedIn = true;
    expect(await destination("/", { headers: wholePage, cookies: note("/feed") })).toBe("/feed");
    const post = "/posts/3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12";
    expect(await destination("/", { headers: wholePage, cookies: note(post) })).toBe(post);
  });

  it("stays on Home when moving there within Radia", async () => {
    login.loggedIn = true;
    const cookies = note("/feed");
    expect(await destination("/", { headers: { rsc: "1" }, cookies })).toBeNull();
    expect(await destination("/", { headers: { "next-router-prefetch": "1" }, cookies })).toBeNull();
    expect(await destination("/", { headers: { "sec-fetch-dest": "empty" }, cookies })).toBeNull();
    expect(await destination("/", { method: "POST", headers: wholePage, cookies })).toBeNull();
    expect(await destination("/?from=nav", { headers: wholePage, cookies })).toBeNull();
  });

  it("only goes back to Radia's own resumable pages", async () => {
    login.loggedIn = true;
    for (const path of ["//evil.example", "https://evil.example", "/login", "/feed?reveal=1", "/people/not-an-id", "/"]) {
      expect(await destination("/", { headers: wholePage, cookies: note(path) }), path).toBeNull();
    }
  });

  it("ignores a cookie that can't be decoded", async () => {
    login.loggedIn = true;
    expect(await destination("/", { headers: wholePage, cookies: { [RESUME_COOKIE]: "%E0%A4%A" } })).toBeNull();
  });

  it("never applies to logged-out visitors", async () => {
    login.loggedIn = false;
    expect(await destination("/", { headers: wholePage, cookies: note("/feed") })).toBe("/login");
  });
});

describe("keeping a refreshed login", () => {
  it("copies the renewed login cookie and its headers onto a redirect", async () => {
    login.loggedIn = true;
    login.refreshed = true;
    try {
      const response = await updateSession(request("/login"));
      expect(getRedirectUrl(response)).toBe("https://radia.test/");
      expect(response.cookies.get("sb-auth")?.value).toBe("renewed");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    } finally {
      login.refreshed = false;
    }
  });

  it("copies it onto a request that's let through, too", async () => {
    login.loggedIn = true;
    login.refreshed = true;
    try {
      const response = await updateSession(request("/feed"));
      expect(getRedirectUrl(response)).toBeNull();
      expect(response.cookies.get("sb-auth")?.value).toBe("renewed");
    } finally {
      login.refreshed = false;
    }
  });
});

describe("Google login's callback", () => {
  it("is let through logged in or logged out", async () => {
    login.loggedIn = false;
    expect(await destination("/auth/callback?code=abc123")).toBeNull();
    expect(await destination("/auth/callback?error=access_denied")).toBeNull();
    expect(await destination("/auth/callback?code=abc123&invite=K7MP3QXR&next=%2Fadd%2FK7MP3QXR")).toBeNull();
    login.loggedIn = true;
    expect(await destination("/auth/callback?code=abc123")).toBeNull();
  });
});

describe("confirming a new Google account's name", () => {
  const emailAccount = { provider: "email", providers: ["email"] };
  const newGoogle = { provider: "google", providers: ["google"] };

  beforeEach(() => {
    login.loggedIn = true;
  });
  afterEach(() => {
    login.appMetadata = emailAccount;
  });

  it("sends a new Google account to /welcome from any other page", async () => {
    login.appMetadata = newGoogle;
    for (const path of ["/", "/feed", "/people", "/settings", "/posts/abc", "/groups/x", "/add/K7MP3QXR", "/join/K7MP3QXR", "/login", "/signup"]) {
      expect(await destination(path), path).toBe("/welcome");
    }
  });

  it("treats an account with no providers listed as a new Google account", async () => {
    login.appMetadata = { provider: "google" };
    expect(await destination("/feed")).toBe("/welcome");
  });

  it("lets a new Google account open /welcome, the callback and the app's data requests", async () => {
    login.appMetadata = newGoogle;
    expect(await destination("/feed")).toBe("/welcome");
    expect(await destination("/welcome")).toBeNull();
    expect(await destination("/auth/callback?code=abc123")).toBeNull();
    for (const path of ["/api/search?q=abc", "/api/people?q=sam"]) {
      const response = await updateSession(request(path));
      expect(getRedirectUrl(response), path).toBeNull();
      expect(response.status, path).toBe(200);
    }
  });

  it("sends everyone else from /welcome to Home", async () => {
    for (const appMetadata of [
      emailAccount,
      { provider: "google", providers: ["google"], name_confirmed: true },
      { provider: "email", providers: ["email", "google"] },
      { provider: "email", providers: ["email", "google"], google_linked: true },
    ]) {
      login.appMetadata = appMetadata;
      expect(await destination("/welcome"), JSON.stringify(appMetadata)).toBe("/");
    }
  });

  it("never sends anyone else to /welcome", async () => {
    login.appMetadata = newGoogle;
    expect(await destination("/feed")).toBe("/welcome");
    for (const appMetadata of [
      emailAccount,
      { provider: "google", providers: ["google"], name_confirmed: true },
      { provider: "email", providers: ["email", "google"] },
    ]) {
      login.appMetadata = appMetadata;
      for (const path of ["/feed", "/people", "/add/K7MP3QXR"]) {
        expect(await destination(path), `${path} ${JSON.stringify(appMetadata)}`).toBeNull();
      }
      expect(await destination("/login"), JSON.stringify(appMetadata)).toBe("/");
    }
  });
});

describe("link previews of invite links", () => {
  const IMESSAGE =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0";
  const SAFARI =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

  it("shows a preview service the invite's preview page, at the same address", async () => {
    login.loggedIn = false;
    for (const [path, page] of [
      ["/add/K7MP3QXR", "/invite-preview/add/K7MP3QXR"],
      ["/join/k7mp-3qxr", "/invite-preview/join/k7mp-3qxr"],
    ]) {
      const response = await updateSession(request(path, { headers: { "user-agent": IMESSAGE } }));
      expect(getRedirectUrl(response), path).toBeNull();
      expect(new URL(getRewrittenUrl(response) ?? "https://radia.test/none").pathname, path).toBe(page);
    }
  });

  it("still sends people to sign-up", async () => {
    login.loggedIn = false;
    expect(await destination("/add/K7MP3QXR", { headers: { "user-agent": SAFARI } })).toBe("/signup?code=K7MP3QXR");
    expect(await destination("/join/K7MP3QXR")).toBe("/signup?code=K7MP3QXR");
  });

  it("only for invite links: a preview service opening another page goes to the log-in page", async () => {
    login.loggedIn = false;
    for (const path of ["/", "/feed", "/add/abc/extra"]) {
      expect(await destination(path, { headers: { "user-agent": IMESSAGE } }), path).toBe("/login");
    }
  });

  it("lets anyone see the preview pages and the cards' pictures, logged in or not", async () => {
    for (const loggedIn of [false, true]) {
      login.loggedIn = loggedIn;
      for (const path of [
        "/invite-preview/add/K7MP3QXR",
        "/invite-preview/join/K7MP3QXR",
        "/invite-preview/add/K7MP3QXR/card/1a2b3c",
        "/invite-preview/join/K7MP3QXR/card/1a2b3c",
        "/invite-preview/card",
        "/opengraph-image",
        "/opengraph-image-1x2y3z",
      ]) {
        const response = await updateSession(request(path));
        expect(getRedirectUrl(response), `${path} (logged ${loggedIn ? "in" : "out"})`).toBeNull();
        expect(response.status, path).toBe(200);
      }
    }
  });

  it("doesn't open anything else that only looks like them", async () => {
    login.loggedIn = false;
    for (const path of [
      "/invite-preview",
      "/invite-preview/other/K7MP3QXR",
      "/invite-preview/add/K7MP3QXR/extra",
      "/invite-preview/add/K7MP3QXR/card",
      "/invite-preview/add/K7MP3QXR/card/1a2b3c/extra",
      "/invite-preview/add/K7MP3QXR/card/ABC",
      "/invite-preview/add/K7MP3QXR/opengraph-image-1x2y3z",
      "/invite-preview/card/extra",
      "/invite-previews/add/K7MP3QXR",
      "/feed/opengraph-image",
      "/opengraph-image/extra",
    ]) {
      expect(await destination(path), path).toBe("/login");
    }
  });

  // Vercel keeps each picture by its whole address, so a made-up query
  // string would have it drawn afresh every time.
  it("drops a query string from the invite cards' pictures, before anything's drawn", async () => {
    for (const loggedIn of [false, true]) {
      login.loggedIn = loggedIn;
      for (const path of ["/invite-preview/card", "/invite-preview/join/K7MP3QXR/card/1a2b3c"]) {
        expect(await destination(`${path}?x=1`), `${path} (logged ${loggedIn ? "in" : "out"})`).toBe(path);
      }
    }
  });

  it("keeps the query string on the preview pages, and on the site's picture (Next puts a version there)", async () => {
    login.loggedIn = false;
    for (const path of ["/invite-preview/add/K7MP3QXR?v=2", "/opengraph-image?3bfc5d9a6f3ef88a"]) {
      const response = await updateSession(request(path));
      expect(getRedirectUrl(response), path).toBeNull();
      expect(response.status, path).toBe(200);
    }
  });
});
