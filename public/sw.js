// Publisher's service worker (2026-12-30): shows an alert this device asked for, and opens what it is about. Nothing else.
// It keeps no pages and answers no requests, on purpose: a kept page would outlive a deploy. lib/device-alerts.ts sends.
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("push", (event) => {
  let m = {};
  try { m = event.data ? event.data.json() : {}; } catch { /* shown without words rather than not at all */ }
  event.waitUntil(
    self.registration.showNotification(m.title || "Publisher needs you", {
      body: m.body || "",
      icon: "/apple-icon",
      tag: m.tag || undefined,
      // One that replaces another still sounds: without this a changed notice, or a second test, arrives in silence.
      renotify: !!m.tag,
      data: { url: m.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // A page of this site only. A new window, never one already open: someone may be writing in it.
  const url = String((event.notification.data && event.notification.data.url) || "");
  const path = url.startsWith("/") && !url.startsWith("//") && !url.includes("\\") ? url : "/notifications";
  event.waitUntil(self.clients.openWindow(path));
});
