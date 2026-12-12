// Cadence offline support: the app shell is cached so it opens without a connection.
// Books and audio live in IndexedDB and don't go through here.
const CACHE = "cadence-v4";
// The voice engine files are pinned to a package version, so they never change in place.
const ENGINE_CACHE = "cadence-engine-v1";
const ROUTES = ["/", "/read", "/listen", "/setup", "/review", "/converting", "/notebook", "/settings"];
const EXTRA = ["/pdf.worker.min.mjs", "/icon.svg", "/icon-192.png", "/icon-512.png", "/manifest.webmanifest"];

async function precache() {
  const cache = await caches.open(CACHE);
  const assets = new Set(EXTRA);
  for (const route of ROUTES) {
    try {
      const res = await fetch(route, { cache: "no-store" });
      if (!res.ok) continue;
      const html = await res.clone().text();
      await cache.put(route, res);
      for (const m of html.matchAll(/\/_next\/static\/[^"'\s)]+/g)) assets.add(m[0]);
    } catch {
      // offline during install; runtime caching fills in later
    }
  }
  await Promise.all(
    [...assets].map((url) =>
      cache.add(url).catch(() => undefined),
    ),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      // Only remove our own old app-shell caches; the voice model (transformers-cache) and shared files must survive updates.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("cadence-v") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function cacheFirst(request, cacheName = CACHE) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) (await caches.open(cacheName)).put(request, res.clone());
  return res;
}

/** How long to wait for the network before showing the saved copy (a weak signal is worse than none). */
const NETWORK_TIMEOUT = 1500;

async function cached(request, fallbackPath) {
  const url = new URL(request.url);
  return (
    (await caches.match(request, { ignoreSearch: true })) ||
    (await caches.match(url.pathname, { ignoreSearch: true })) ||
    (fallbackPath && (await caches.match(fallbackPath))) ||
    undefined
  );
}

/**
 * Fresh from the network when it answers quickly; otherwise the saved copy, while the network
 * request carries on in the background and refreshes the cache for next time.
 */
async function networkFirst(request, fallbackPath) {
  const network = fetch(request).then(async (res) => {
    if (res.ok) await (await caches.open(CACHE)).put(request, res.clone());
    return res;
  });
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT));
  try {
    const first = await Promise.race([network, timeout]);
    if (first) return first;
    // Too slow: answer from the cache if we can, else keep waiting for the network.
    return (await cached(request, fallbackPath)) || (await network);
  } catch {
    const hit = await cached(request, fallbackPath);
    if (hit) return hit;
    throw new Error("offline");
  }
}

// A PDF shared from another app: park it in a cache and open the library to import it.
async function receiveShare(request) {
  try {
    const form = await request.formData();
    const file = form.getAll("pdf").find((f) => f && typeof f !== "string");
    if (file) {
      const cache = await caches.open("cadence-share");
      await cache.put(
        "/shared-pdf",
        new Response(file, { headers: { "Content-Type": file.type || "application/pdf", "X-Filename": encodeURIComponent(file.name || "Shared.pdf") } }),
      );
    }
  } catch {
    // fall through to the library either way
  }
  return Response.redirect("/?shared=1", 303);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === "POST" && url.pathname === "/share-target") return event.respondWith(receiveShare(request));
  if (request.method !== "GET") return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) return event.respondWith(cacheFirst(request));
  if (url.pathname.startsWith("/kokoro/")) return event.respondWith(cacheFirst(request, ENGINE_CACHE));
  if (request.mode === "navigate") return event.respondWith(networkFirst(request, "/"));
  event.respondWith(networkFirst(request));
});
