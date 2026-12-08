// The apps and services that fetch a link to show a preview card for it,
// recognised by the User-Agent they send. iMessage sends
// "facebookexternalhit … Twitterbot", Signal sends "WhatsApp/2", Telegram
// sends "TelegramBot (like TwitterBot)", and Messenger and Instagram send
// "facebookexternalhit".
//
// This is Next.js's own list of "HTML-limited bots"
// (next/dist/shared/lib/router/utils/html-bots.js) plus a few more preview
// services. It never names an app's built-in browser (Instagram's,
// Snapchat's…; see src/features/first-run/device.ts), because people open
// links in those. So WhatsApp counts only at the start: its preview fetcher
// sends "WhatsApp/2…", while its browser on Android ends with "WhatsApp/2…".
// And Sogou counts only for its fetchers ("Sogou web spider…"), not its
// phone browser ("SogouMobileBrowser").
//
// Used by the proxy (a logged-out invite link shows these the preview page
// instead of sending them to sign-up) and by next.config.ts (these get a
// page's details at the top of the page, where they look). No imports, so
// next.config.ts can load it.
export const LINK_PREVIEW_BOTS =
  /[\w-]+-Google|Google-[\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou[\w -]*spider|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|^WhatsApp\/|SkypeUriPreview|Yeti|googleweblight|TelegramBot|Snap URL Preview|Pinterestbot|Cardyb|Mastodon|Embedly|Iframely/i;
