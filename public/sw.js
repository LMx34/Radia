// Radia's service worker. Phones and computers run it in the background to
// show the notifications Radia's server sends (Settings, Notifications), and
// to open the right page when one is tapped. It doesn't keep copies of pages
// for offline use.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { body: event.data ? event.data.text() : "" };
  }
  // Every push must show a notification (phones stop delivering them otherwise).
  event.waitUntil(
    self.registration.showNotification(message.title || "Radia", {
      body: message.body || "",
      icon: "/icon-192.png",
      badge: "/badge-96.png", // the small one-colour icon in Android's status bar
      tag: message.tag || undefined,
      data: { url: message.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin);
  // Only ever open pages on Radia itself.
  const url = target.origin === self.location.origin ? target.href : self.location.origin + "/";

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        await client.focus();
        try {
          await client.navigate(url);
          return;
        } catch {
          // Some windows can't be steered from here; open a new one instead.
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
