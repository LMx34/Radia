// The login gate (src/lib/supabase/proxy.ts) and the play-saving job's
// address: Supabase Cron calls POST /api/spotify/plays without a login (it
// checks its own password, as /api/notifications/scheduled does), so the gate
// lets it through. The suggestions and playlists addresses stay behind the
// login.
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getRedirectUrl } from "next/experimental/testing/server";
import { updateSession } from "@/lib/supabase/proxy";

// Stands in for Supabase's login check: nobody is logged in.
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getClaims: async () => ({ data: null, error: null }) },
  }),
}));

const request = (path: string, method = "GET") => new NextRequest(`https://radia.test${path}`, { method });

describe("the play-saving job's address, logged out", () => {
  it("is let through to its own password check, while the suggestions and playlists addresses still need a login", async () => {
    const job = await updateSession(request("/api/spotify/plays", "POST"));
    expect(job.status).toBe(200);
    expect(getRedirectUrl(job)).toBeNull();
    for (const path of ["/api/spotify/suggestions", "/api/spotify/playlists", "/api/spotify/playlists/37i9dQZF1DXcBWIGoYBM5M"]) {
      const blocked = await updateSession(request(path));
      expect(blocked.status, path).toBe(401);
    }
    const lookalike = await updateSession(request("/api/spotify/plays-other", "POST"));
    expect(lookalike.status).toBe(401);
  });
});
