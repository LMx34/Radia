// The "Spotify connected" pill on your own profile
// (src/features/spotify/profile-badge.tsx) and Settings' Spotify picture
// (getProfilePicture in src/features/spotify/spotify-accounts.ts).
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const getMySpotifyStatus = vi.hoisted(() => vi.fn());
vi.mock("@/features/spotify/actions", () => ({ getMySpotifyStatus }));

const { ProfileSpotifyBadge } = await import("@/features/spotify/profile-badge");
const { getProfilePicture } = await import("@/features/spotify/spotify-accounts");

const status = (enabled: boolean, connected: boolean) => ({ enabled, connected, spotifyName: null, dismissed: false });

async function badge() {
  const element = await ProfileSpotifyBadge();
  return element ? renderToStaticMarkup(element) : "";
}

describe("The profile's Spotify pill", () => {
  it("shows Spotify's logo and the words Spotify connected, while connected", async () => {
    getMySpotifyStatus.mockResolvedValueOnce(status(true, true));
    const html = await badge();
    expect(html).toContain("Spotify connected");
    expect(html).toContain("data-spotify-badge");
    expect(html.match(/<svg/g)).toHaveLength(1);
  });

  it("shows nothing when not connected, or with the feature off", async () => {
    getMySpotifyStatus.mockResolvedValueOnce(status(true, false));
    expect(await badge()).toBe("");
    getMySpotifyStatus.mockResolvedValueOnce(status(false, false));
    expect(await badge()).toBe("");
  });
});

describe("getProfilePicture", () => {
  afterEach(() => vi.unstubAllGlobals());

  const answer = (status: number, body: unknown) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

  it("asks /v1/me with the person's token and picks the smallest picture at least 64px", async () => {
    answer(200, {
      id: "ben",
      images: [
        { url: "https://i.scdn.co/image/big", width: 300 },
        { url: "https://i.scdn.co/image/small", width: 64 },
      ],
    });
    expect(await getProfilePicture("token-1")).toBe("https://i.scdn.co/image/small");
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("https://api.spotify.com/v1/me");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer token-1");
  });

  it("takes the biggest when all are smaller than 64px, or have no width", async () => {
    answer(200, { images: [{ url: "https://i.scdn.co/image/a", width: null }, { url: "https://i.scdn.co/image/b", width: 32 }] });
    expect(await getProfilePicture("t")).toBe("https://i.scdn.co/image/b");
  });

  it("never gives an address that isn't https", async () => {
    answer(200, { images: [{ url: "javascript:alert(1)", width: 300 }, { url: "http://i.scdn.co/x", width: 300 }] });
    expect(await getProfilePicture("t")).toBeNull();
  });

  it("is null with no pictures, a refusal, or no answer", async () => {
    answer(200, { id: "ben", images: [] });
    expect(await getProfilePicture("t")).toBeNull();
    answer(401, { error: "expired" });
    expect(await getProfilePicture("t")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    expect(await getProfilePicture("t")).toBeNull();
  });
});
