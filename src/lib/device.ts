// What kind of device and browser Radia is running in, worked out from the
// browser's user agent (the line every browser sends to describe itself).
// Plain functions with no `window`, so scripts can test them
// (npm run test:device). Used by the first-run setup and the in-app browser
// notice.

export type Platform = "iphone" | "android" | "desktop";

// "iphone" covers iPhones, iPods and iPads. Newer iPads describe themselves
// as Macs, but Macs have no touch screen.
export function platformOf(userAgent: string, maxTouchPoints = 0): Platform {
  if (/iPhone|iPad|iPod/.test(userAgent)) return "iphone";
  if (/Macintosh/.test(userAgent) && maxTouchPoints > 1) return "iphone";
  if (/Android/.test(userAgent)) return "android";
  return "desktop";
}

// What to call an Apple device on screen.
export function appleDeviceName(userAgent: string, maxTouchPoints = 0): "iPhone" | "iPad" {
  return /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1) ? "iPad" : "iPhone";
}

export type IosBrowser = "safari" | "chrome" | "firefox" | "edge" | "other";

// Which browser, on an iPhone or iPad. Chrome, Firefox and Edge say so; the
// rest that say "Safari/" are Safari (or behave like it).
export function iosBrowserOf(userAgent: string): IosBrowser {
  if (/CriOS\//.test(userAgent)) return "chrome";
  if (/FxiOS\//.test(userAgent)) return "firefox";
  if (/EdgiOS\//.test(userAgent)) return "edge";
  if (/Safari\//.test(userAgent)) return "safari";
  return "other";
}

export type AndroidBrowser = "chrome" | "samsung" | "firefox" | "edge" | "other";

// Which browser, on an Android phone (for where its menu button is).
export function androidBrowserOf(userAgent: string): AndroidBrowser {
  if (/SamsungBrowser\//.test(userAgent)) return "samsung";
  if (/Firefox\//.test(userAgent)) return "firefox";
  if (/EdgA\//.test(userAgent)) return "edge";
  if (/OPR\/|YaBrowser\/|UCBrowser\//.test(userAgent)) return "other";
  if (/Chrome\//.test(userAgent)) return "chrome";
  return "other";
}

// Apps with their own built-in browser. Friends often open Radia links from
// a chat, and these browsers can't add Radia to the Home Screen.
// (Messenger comes before Facebook: its user agent mentions both.)
const IN_APP_BROWSERS: [name: string, pattern: RegExp][] = [
  ["Instagram", /Instagram/i],
  ["Messenger", /MessengerForiOS|MessengerLite|FB_IAB\/MESSENGER|Orca-Android|\bMessenger\b/i],
  ["Facebook", /FBAN\/|FBAV\/|FB_IAB|FBIOS|FB4A/],
  ["WhatsApp", /WhatsApp/i],
  ["TikTok", /musical_ly|BytedanceWebview|TikTok/i],
  ["Snapchat", /Snapchat/i],
  ["LinkedIn", /LinkedInApp/i],
  ["Pinterest", /Pinterest/i],
  ["X", /\bTwitter/i],
  ["LINE", /\bLine\/\d/],
  ["WeChat", /MicroMessenger/i],
  ["Telegram", /Telegram/i],
  ["Discord", /Discord/i],
  ["Reddit", /\bReddit\//i],
  ["the Google app", /\bGSA\//],
];

// The app whose built-in browser this is ("Instagram"), "an app" for one we
// can't name, or null in a proper browser.
//
// Only ask this outside the Home Screen app: on an iPhone, the Home Screen
// app's user agent can look like an app's built-in browser.
export function inAppBrowserOf(userAgent: string, maxTouchPoints = 0): string | null {
  for (const [name, pattern] of IN_APP_BROWSERS) {
    if (pattern.test(userAgent)) return name;
  }
  const platform = platformOf(userAgent, maxTouchPoints);
  // Android apps showing a page in their own "WebView" add "wv".
  if (platform === "android" && /; wv\)/.test(userAgent)) return "an app";
  // On an iPhone every real browser says "Safari/"; apps' browsers don't.
  if (platform === "iphone" && /AppleWebKit/.test(userAgent) && !/Safari\//.test(userAgent)) return "an app";
  return null;
}
