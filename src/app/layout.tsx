import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Damion, Outfit, Permanent_Marker, Share_Tech_Mono } from "next/font/google";
import Script from "next/script";
import { FESTIVE_SEASONS, FESTIVE_TIME_ZONE } from "@/config";
import { SHARE_DESCRIPTION } from "@/features/codes/invite-preview";
import { festiveScript } from "@/features/festive/season";
import { INSTALL_OFFER_SCRIPT } from "@/features/first-run/memory";
import { NO_FOCUS_ZOOM_SCRIPT } from "@/lib/no-focus-zoom";
import "./globals.css";

// Outfit for everything you read.
const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
});

// The script font for the "Radia" name.
const damion = Damion({
  variable: "--font-damion",
  subsets: ["latin"],
  weight: "400",
});

// The countdown digits, and personal and group codes (easy to read out).
const shareTechMono = Share_Tech_Mono({
  variable: "--font-share-tech-mono",
  subsets: ["latin"],
  weight: "400",
});

// The printing on the stereo (MON–SUN, COUNT, DOWN).
const barlowCondensed = Barlow_Condensed({
  variable: "--font-barlow-condensed",
  subsets: ["latin"],
  weight: "600",
});

// Handwriting, for the words "Midweek Mix" only (on its CD's masking tape).
const permanentMarker = Permanent_Marker({
  variable: "--font-permanent-marker",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: { default: "Radia", template: "%s · Radia" },
  description: "One song each, revealed together every Sunday.",
  // Opened from an iPhone home screen: full-screen, called "Radia", with the
  // clock and battery shown over the app's dark background.
  appleWebApp: { capable: true, title: "Radia", statusBarStyle: "black-translucent" },
  // The preview card when a Radia link is shared in iMessage, WhatsApp and
  // the like (its picture is opengraph-image.tsx). Invite links have their
  // own (src/app/(auth)/invite-preview).
  openGraph: { type: "website", siteName: "Radia", title: "Radia", description: SHARE_DESCRIPTION, locale: "en_GB" },
  twitter: { card: "summary_large_image", title: "Radia", description: SHARE_DESCRIPTION },
};

export const viewport: Viewport = {
  themeColor: "#121015",
  // Lets the page use the whole phone screen; the bottom bar pads itself
  // clear of the iPhone home indicator.
  viewportFit: "cover",
  // Like an app: pinching out never leaves the page zoomed out smaller than
  // the screen (it springs back, as on every page). Zooming in still works.
  minimumScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the festive script may add data-festive to
    // <html> before React takes over (this element only, not its children).
    <html
      lang="en-GB"
      suppressHydrationWarning
      className={`${outfit.variable} ${damion.variable} ${shareTechMono.variable} ${barlowCondensed.variable} ${permanentMarker.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        {/* Catches Android's offer to install Radia, which can come before the
            page is ready (for the first-run setup's "Install Radia" button). */}
        <Script id="radia-install-offer" strategy="beforeInteractive">
          {INSTALL_OFFER_SCRIPT}
        </Script>
        {/* Stops iPhones zooming in when a text box is tapped (pinching
            still zooms). See src/lib/no-focus-zoom.ts. */}
        <Script id="radia-no-focus-zoom" strategy="beforeInteractive">
          {NO_FOCUS_ZOOM_SCRIPT}
        </Script>
        {/* The festive looks (Christmas, New Year): marks <html> with today's
            theme from FESTIVE_SEASONS, before the page becomes interactive
            (src/features/festive/season.ts). */}
        <Script id="radia-festive" strategy="beforeInteractive">
          {festiveScript(FESTIVE_SEASONS, FESTIVE_TIME_ZONE)}
        </Script>
        {children}
      </body>
    </html>
  );
}
