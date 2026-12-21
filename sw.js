// Inspenox Business Suite — Service Worker for App Shell, Offline Resilience & Push Notifications
const ERP_SW_CACHE = "erp-app-shell-v20261221_v32";
const PRECACHE_URLS = [
  "/admin/erp.webmanifest",
  "/assets/favicon-192x192.png",
  "/assets/favicon-512x512.png",
  "/assets/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(ERP_SW_CACHE)
      .then((cache) => Promise.allSettled(PRECACHE_URLS.map((u) => cache.add(u))))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("message", (event) => {
  if (event && event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith("erp-app-shell-") && k !== ERP_SW_CACHE).map((k) => caches.delete(k))
      ))
      .catch(() => {})
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (!req || req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  // Never cache live version manifest or financial/stock API calls
  if (url.pathname === "/version.json") {
    event.respondWith(
      fetch(req, { cache: "no-store" }).catch(() => new Response("{}", { status: 503, headers: { "Content-Type": "application/json" } }))
    );
    return;
  }

  // Never serve cached financial / stock API data — always hit live server
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(req).catch(() => new Response(
        JSON.stringify({
          success: false,
          offline: true,
          error: "Network offline — cannot reach ERP server. Reconnect and try again."
        }),
        { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }
      ))
    );
    return;
  }

  // Navigation requests (/admin, /admin/dashboard, etc.): Network-first with clean offline fallback
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(ERP_SW_CACHE).then((c) => c.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          return new Response(
            `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Business ERP — Offline</title><style>body{font-family:system-ui,sans-serif;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;text-align:center}.card{background:#1e293b;border:1px solid rgba(148,163,184,0.2);border-radius:16px;padding:28px;max-width:400px}button{background:#4f46e5;color:#fff;border:none;border-radius:10px;padding:10px 20px;font-weight:700;cursor:pointer;margin-top:14px}</style></head><body><div class="card"><h2>📡 You Are Offline</h2><p style="color:#94a3b8;font-size:14px;">Business ERP requires an active internet connection to load live GST invoices, stock balances, and accounts.</p><button onclick="window.location.reload()">↻ Retry Connection</button></div></body></html>`,
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
          );
        })
    );
    return;
  }

  // Static shell assets (/admin/*.js, *.css, /assets/*): Network-first so deploys reflect immediately, fallback to cache offline
  if (url.pathname.startsWith("/admin/") || url.pathname.startsWith("/assets/")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(ERP_SW_CACHE).then((c) => c.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
  }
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
