import type { MetadataRoute } from "next";

// Describes Radia as an app, so phones can add it to the home screen with its
// own icon and open it full-screen, without the browser's address bar.
// (Icons are made by `npm run icons`.)
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Radia",
    short_name: "Radia",
    description: "One song each, revealed together every Sunday.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#121015",
    theme_color: "#121015",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
