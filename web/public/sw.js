/*
 * Ghazette's service worker: offline reading, and push notices.
 *
 * Written for a reader on patchy mobile data in Ghana, so the rules are deliberately narrow.
 *
 * It does NOT try to save pages. Ghazette is a React application: a saved page renders for a moment
 * and then asks the network for the code of its own routes, which is exactly what is missing, so the
 * reader gets an error where they expected a bill. Instead, opening a bill quietly saves its wording
 * as data, and /offline.html reads that back with no framework and no further requests.
 *
 * Nothing about anyone's own participation is saved: no votes, no proposals, no account pages. Which
 * bills were saved is itself private on a shared phone, so it is all dropped at sign out.
 */
const VERSION = "v2";
const SHELL = `ghazette-shell-${VERSION}`;
const BILLS = `ghazette-bills-${VERSION}`;
const SHELL_FILES = ["/offline.html", "/icon-192.png", "/icon-96.png"];
/** A bill's own page. Opening one saves its wording for later. */
const BILL = /^\/bills\/([a-z0-9][a-z0-9-]*)$/;
/** Never saved: anything naming a person, their input, or a signed-in view. */
const PRIVATE = /^\/(account|signin|signup|notifications|admin|dashboard|desk|clerk|speaker|moderation|drafting|merge|api)/;
/** Enough to be useful on a phone with little room; the oldest go first. */
const MAX_BILLS = 25;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keep = [SHELL, BILLS];
    await Promise.all((await caches.keys()).filter((k) => !keep.includes(k)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function trim(cache, max) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}

/** Saves a bill's wording in the background. Never delays the page the reader asked for. */
async function saveBill(slug) {
  try {
    const res = await fetch(`/bills/${slug}/offline.json`, { credentials: "same-origin" });
    if (!res.ok) return;
    const cache = await caches.open(BILLS);
    await cache.put(`/bills/${slug}/offline.json`, res.clone());
    await trim(cache, MAX_BILLS);
  } catch { /* no signal, or the reader may not see this bill: nothing to save */ }
}

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || PRIVATE.test(url.pathname)) return;

  // The build's own files are content-addressed, so a saved copy is always the right one.
  if (url.pathname.startsWith("/_next/static/") || /\.(png|webp|svg|woff2?|css)$/.test(url.pathname)) {
    e.respondWith((async () => {
      const hit = await caches.match(request);
      if (hit) return hit;
      try {
        const res = await fetch(request);
        if (res.ok) {
          const cache = await caches.open(SHELL);
          await cache.put(request, res.clone());
        }
        return res;
      } catch (err) {
        // Must still answer with a Response: resolving to nothing fails the whole page.
        return new Response("", { status: 504, statusText: "Offline" });
      }
    })());
    return;
  }

  if (request.mode !== "navigate") return;

  e.respondWith((async () => {
    try {
      const res = await fetch(request);
      // Opening a bill saves its wording, after the page is on its way to the reader.
      const bill = BILL.exec(url.pathname);
      if (bill && res.ok) e.waitUntil(saveBill(bill[1]));
      return res;
    } catch {
      // No signal. Answer with the saved reader itself, not a redirect to it: a redirect is another
      // navigation, which would fail the same way and loop. The address stays the bill's own, so
      // reloading once there is a signal brings back the real page.
      const saved = await caches.match("/offline.html");
      if (saved) {
        return new Response(await saved.text(), {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
      return new Response("You are offline, and nothing is saved on this device yet.", {
        status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
  })());
});

/**
 * Which bills a person read is their business, and a phone may be shared, so everything saved is
 * dropped the moment they sign out.
 */
self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "forget-pages") {
    e.waitUntil(caches.delete(BILLS).then(() => e.source && e.source.postMessage({ type: "pages-forgotten" })));
  }
});

/* ---- Push ---- */

self.addEventListener("push", (e) => {
  let n = {};
  try { n = e.data ? e.data.json() : {}; } catch { /* a push with no readable body still wakes the app */ }
  const title = n.title || "Ghazette";
  e.waitUntil(self.registration.showNotification(title, {
    body: n.body || "",
    icon: "/icon-192.png",
    badge: "/icon-96.png",
    tag: n.tag || n.link || "ghazette",
    // A later notice about the same bill replaces the earlier one instead of stacking up.
    renotify: !!n.tag,
    data: { link: n.link || "/notifications" },
    lang: "en-GH",
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const link = (e.notification.data && e.notification.data.link) || "/notifications";
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    // Reuse a tab that is already open rather than piling up windows.
    for (const c of all) if (new URL(c.url).origin === self.location.origin && "focus" in c) {
      await c.focus();
      if ("navigate" in c) { try { await c.navigate(link); } catch { /* focus alone is enough */ } }
      return;
    }
    await self.clients.openWindow(link);
  })());
});

/** The browser can retire a subscription at any time; tell the server so it stops sending to it. */
self.addEventListener("pushsubscriptionchange", (e) => {
  e.waitUntil((async () => {
    const sub = await self.registration.pushManager.subscribe(e.oldSubscription?.options ?? { userVisibleOnly: true });
    await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ old: e.oldSubscription?.endpoint ?? null, subscription: sub.toJSON() }),
    }).catch(() => {});
  })());
});
