import type { NextConfig } from "next";
import { LINK_PREVIEW_BOTS } from "./src/features/codes/link-preview-bots";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Link-preview services (iMessage, WhatsApp…) read a page's details only
  // from the top of the page, so these get them there rather than streamed
  // in later. It's Next's own list plus a few more.
  htmlLimitedBots: LINK_PREVIEW_BOTS,
  partialPrefetching: true,
  // The dev server trusts only localhost, and refuses its live-reload
  // connection to any other address, which leaves pages lifeless (no
  // buttons, pop-ups or countdown). Connecting Spotify locally needs
  // http://127.0.0.1:3000 (Spotify accepts only the loopback IP), so it's
  // trusted too. Development only; it changes nothing on Vercel.
  allowedDevOrigins: ["127.0.0.1"],
  images: {
    // Album covers come from Spotify's image servers.
    remotePatterns: [
      { protocol: "https", hostname: "**.scdn.co" },
      { protocol: "https", hostname: "**.spotifycdn.com" },
    ],
  },
  // The service worker (for notifications): always fetch the latest version,
  // and let it run only Radia's own code.
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
