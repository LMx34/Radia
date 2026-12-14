// The login gate (src/lib/supabase/proxy.ts) for resetting a password:
// /forgot-password is for logged-out visitors (logged-in people go Home, as
// from /login), and /reset-password opens whether the visitor is logged in or
// not, never sending them elsewhere first.
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getRedirectUrl } from "next/experimental/testing/server";
import { updateSession } from "@/lib/supabase/proxy";

// Stands in for Supabase's login check: `loggedIn` decides the answer, and
// `appMetadata` is the login's app_metadata claim.
const EMAIL_ACCOUNT = { provider: "email", providers: ["email"] };
const login = vi.hoisted(() => ({
  loggedIn: false,
  appMetadata: { provider: "email", providers: ["email"] } as Record<string, unknown>,
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: async () => ({
        data: login.loggedIn ? { claims: { sub: "someone", app_metadata: login.appMetadata } } : null,
        error: null,
      }),
    },
  }),
}));

afterEach(() => {
  login.loggedIn = false;
  login.appMetadata = EMAIL_ACCOUNT;
});

type RequestOptions = { method?: string; headers?: Record<string, string> };

// Where a response sends the browser, as a path with its query (or null if
// it lets the request through).
async function destination(path: string, { method = "GET", headers = {} }: RequestOptions = {}) {
  const response = await updateSession(new NextRequest(`https://radia.test${path}`, { method, headers }));
  const url = getRedirectUrl(response);
  if (!url) return null;
  const parsed = new URL(url);
  return parsed.pathname + parsed.search;
}

const LINK = "/reset-password?token_hash=pkce_0123456789abcdef&type=recovery";

describe("/forgot-password", () => {
  it("opens for logged-out visitors", async () => {
    login.loggedIn = false;
    expect(await destination("/forgot-password")).toBeNull();
  });

  it("lets a logged-out visitor send its form (a server action)", async () => {
    login.loggedIn = false;
    expect(await destination("/forgot-password", { method: "POST", headers: { "next-action": "abc123" } })).toBeNull();
  });

  it("sends logged-in people Home, as /login and /signup do", async () => {
    login.loggedIn = true;
    expect(await destination("/forgot-password")).toBe("/");
    expect(await destination("/login")).toBe("/");
  });
});

describe("/reset-password", () => {
  it("opens for logged-out visitors, keeping the link's token_hash", async () => {
    login.loggedIn = false;
    expect(await destination(LINK)).toBeNull();
    expect(await destination("/reset-password")).toBeNull();
  });

  it("lets a logged-out visitor send its form (a server action)", async () => {
    login.loggedIn = false;
    expect(await destination(LINK, { method: "POST", headers: { "next-action": "abc123" } })).toBeNull();
  });

  it("opens whether the visitor is logged in or not, never sending them elsewhere first", async () => {
    login.loggedIn = false;
    expect(await destination(LINK)).toBeNull();
    login.loggedIn = true;
    expect(await destination(LINK)).toBeNull();
    expect(await destination("/reset-password")).toBeNull();
    // An email account that has since been linked to Google opens it too
    // (the page and setNewPassword deal with it).
    login.appMetadata = { provider: "email", providers: ["email", "google"], google_linked: true };
    expect(await destination(LINK)).toBeNull();
  });
});
