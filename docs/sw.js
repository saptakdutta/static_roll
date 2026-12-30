// Service worker: keeps a copy of the app so it still opens without a
// connection. "Network first": the latest files are used whenever they can be
// fetched, and the saved copy is used when they can't.
// Map images are deliberately not saved, to keep browser storage small.

const CACHE_PREFIX = "static-roll-";
const CACHE = CACHE_PREFIX + "v1";
const TIMEOUT_MS = 4000; // on a weak connection, give up and use the saved copy

// Add any new app file (.js, .css) here. Wiki pages and token images are
// picked up from their index.json manifests.
const APP_FILES = [
  "./",
  "./index.html",
  "./css/styles.css",
  "./js/main.js",
  "./js/offline.js",
  "./js/views.js",
  "./js/wiki.js",
  "./js/character.js",
  "./js/dice.js",
  "./js/maps.js",
  "./js/activemap.js",
  "./js/net.js",
  "./js/peer.js",
  "./js/vendor/marked.esm.js",
  "./js/vendor/peerjs.esm.js",
  "./wiki/index.json",
  "./tokens/index.json",
  "./maps/index.json",
];

// Fetch a file, checking with the server rather than the browser's HTTP cache,
// and save a copy if it arrived.
async function download(url) {
  const response = await fetch(url, { cache: "no-cache" });
  if (response.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(url, response.clone());
  }
  return response;
}

async function manifestEntries(url) {
  const response = await download(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
}

// Save the whole app, including wiki pages that haven't been opened yet.
async function saveEverything() {
  await Promise.all(APP_FILES.map(async (url) => {
    const response = await download(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
  }));

  const wiki = await manifestEntries("./wiki/index.json");
  const tokens = await manifestEntries("./tokens/index.json");
  const content = [
    ...(wiki.pages || []).map((p) => `./wiki/${p.slug}.md`),
    ...(tokens.tokens || []).map((t) => `./tokens/${t.file}`),
  ];
  // One missing page or image shouldn't stop the rest from being saved.
  await Promise.allSettled(content.map(download));
}

self.addEventListener("install", (event) => {
  event.waitUntil(saveEverything().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    // Only remove this app's old caches; other sites may share the origin.
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((n) => n.startsWith(CACHE_PREFIX) && n !== CACHE)
        .map((n) => caches.delete(n))
    );
    await self.clients.claim();
  })());
});

// The page asks for this on each visit, so new wiki pages get saved too.
self.addEventListener("message", (event) => {
  if (event.data === "refresh") {
    event.waitUntil(saveEverything().catch(() => {}));
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;

  const path = url.pathname.slice(scope.pathname.length);
  if (path.startsWith("maps/") && path !== "maps/index.json") return; // map images

  url.search = "";
  const network = download(url.href);
  // Let a slow download finish (and update the cache) after we've answered.
  event.waitUntil(network.catch(() => {}));
  event.respondWith(networkFirst(url.href, network));
});

async function networkFirst(url, network) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(url);
  if (!saved) return network;

  const timeout = new Promise((resolve) => setTimeout(resolve, TIMEOUT_MS));
  try {
    const response = await Promise.race([network, timeout]);
    // Timed out, or the server is having trouble: use the saved copy.
    return response && response.status < 500 ? response : saved;
  } catch {
    return saved; // offline
  }
}
