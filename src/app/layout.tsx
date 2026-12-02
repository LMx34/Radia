import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Pacifico } from "next/font/google";
import Script from "next/script";
import { INSTALL_OFFER_SCRIPT } from "@/features/first-run/memory";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// The script font for the "Radia" name.
const pacifico = Pacifico({
  variable: "--font-pacifico",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: { default: "Radia", template: "%s · Radia" },
  description: "One song each, revealed together every Sunday.",
  // Opened from an iPhone home screen: full-screen, called "Radia", with the
  // clock and battery shown over the app's dark background.
  appleWebApp: { capable: true, title: "Radia", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#160a29",
  // Lets the page use the whole phone screen; the bottom bar pads itself
  // clear of the iPhone home indicator.
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en-GB"
      className={`${geistSans.variable} ${geistMono.variable} ${pacifico.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        {/* Catches Android's offer to install Radia, which can come before the
            page is ready (for the first-run setup's "Install Radia" button). */}
        <Script id="radia-install-offer" strategy="beforeInteractive">
          {INSTALL_OFFER_SCRIPT}
        </Script>
        {children}
      </body>
    </html>
  );
}
