const RELEASE = "parsacar-v20.3";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  const cacheNames = await caches.keys();
  await Promise.all(cacheNames.map((cacheName) => caches.delete(cacheName)));
  await self.clients.claim();
})()));

async function newestNotification() {
  try {
    const response = await fetch("/api/notifications/inbox?limit=1", { credentials:"same-origin", cache:"no-store" });
    if (!response.ok) throw new Error("inbox unavailable");
    const data = await response.json();
    return data.notifications?.[0] || null;
  } catch {
    return null;
  }
}

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let payload = null;
    try { payload = event.data?.json?.() || null; } catch {}
    const notification = payload || await newestNotification();
    const title = notification?.title || "اعلان جدید پارساکار";
    const body = notification?.detail || notification?.body || "برای مشاهده جزئیات، کارتابل را باز کنید.";
    const url = notification?.linkUrl || notification?.link_url || "/notifications-v18";
    await self.registration.showNotification(title, {
      body,
      icon:"/pwa/icon-192.png",
      badge:"/pwa/icon-192.png",
      tag:notification?.id ? `parsacar-${notification.id}` : RELEASE,
      renotify:true,
      data:{ url, notificationId:notification?.id || null },
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL(event.notification.data?.url || "/notifications-v18", self.location.origin).href;
    const windows = await self.clients.matchAll({ type:"window", includeUncontrolled:true });
    for (const client of windows) {
      if ("navigate" in client) await client.navigate(target);
      return client.focus();
    }
    return self.clients.openWindow(target);
  })());
});
