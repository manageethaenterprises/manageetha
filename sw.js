// Business ERP — Service Worker for Web & Push Notifications
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("notificationclick", (event) => {
  const notif = event.notification;
  const data = (notif && notif.data) || {};
  if (notif) notif.close();

  const route = String(data.target_route || "gen_notifications").replace(/^#/, "");
  const targetUrl = `/admin/dashboard#${route}`;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url && client.url.includes("/admin/dashboard") && "focus" in client) {
          try {
            client.postMessage({
              type: "ERP_NOTIFICATION_CLICK",
              notification_id: data.notification_id || null,
              target_route: route,
              company_id: data.company_id || null
            });
          } catch (_) {}
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});

self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload = {};
  try {
    payload = event.data.json();
  } catch (_) {
    try {
      payload = { title: "Business ERP Notification", body: event.data.text() };
    } catch (__) {
      payload = { title: "Business ERP Notification", body: "You have a new system alert." };
    }
  }

  const origin = (self.location && self.location.origin) ? self.location.origin : "";
  const title = payload.title || "Business ERP";
  const priority = String(payload.priority || "medium").toLowerCase();
  const options = {
    body: payload.body || payload.message || "",
    icon: payload.icon || `${origin}/assets/favicon-192x192.png`,
    badge: `${origin}/assets/favicon-48x48.png`,
    tag: payload.tag || (payload.id ? `erp-notif-${payload.id}` : "erp-notif-push"),
    renotify: true,
    silent: false,
    requireInteraction: priority === "critical",
    data: {
      notification_id: payload.id || null,
      target_route: payload.target_route || "gen_notifications",
      company_id: payload.company_id || null
    }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});
