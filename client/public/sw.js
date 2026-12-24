// Krikbuzz Live Service Worker (handwritten, no Workbox)
// Bump VERSION on each release to rotate caches and trigger update prompt.
const VERSION = '1.1.0';
const SHELL_CACHE = `kb-shell-${VERSION}`;
const DATA_CACHE = `kb-data-${VERSION}`;
const MAX_DATA_ENTRIES = 30;

const PRECACHE_URLS = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-512-maskable.png',
  '/icons/apple-touch-icon.png',
  '/icons/badge-72.png',
];

const PUBLIC_DATA_RE =
  /^\/api\/matches(?:\/[^/]+\/(?:snapshot|scoreboard|balls|commentary))?$/;
const ASSET_RE =
  /^\/(?:assets\/|icons\/|players\/|manifest\.webmanifest$|favicon)/;

function isCacheableResponse(response) {
  return Boolean(response && response.status === 200 && response.type === 'basic');
}

function classify(request, currentOrigin) {
  if (!request || request.method !== 'GET') return 'ignore';

  const upgrade = request.headers?.get?.('upgrade');
  if (upgrade) return 'ignore';

  let url;
  try {
    url = new URL(request.url, currentOrigin);
  } catch {
    return 'ignore';
  }

  if (currentOrigin && url.origin !== currentOrigin) return 'ignore';
  const p = url.pathname;

  if (p.startsWith('/ws') || p.startsWith('/api/auth/') || p.startsWith('/api/health')) {
    return 'ignore';
  }
  if (/^\/api\/matches\/[^/]+\/(?:chat|ask|predictions|leaderboard|simulate)/.test(p)) {
    return 'ignore';
  }

  if (PUBLIC_DATA_RE.test(p)) {
    return 'data';
  }

  // Never cache any other request that carries an Authorization header.
  if (request.headers?.get?.('authorization')) return 'ignore';

  if (p.startsWith('/api/')) return 'ignore';
  if (ASSET_RE.test(p)) return 'asset';
  if (request.mode === 'navigate') return 'navigate';
  return 'ignore';
}

async function trimCacheEntries(cache, maxEntries = MAX_DATA_ENTRIES) {
  const keys = await cache.keys();
  const excess = keys.length - maxEntries;
  for (let i = 0; i < excess; i++) {
    await cache.delete(keys[i]);
  }
}

async function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function addFromCacheHeader(cachedResponse) {
  const headers = new Headers(cachedResponse.headers);
  headers.set('X-KB-From-Cache', '1');
  const body = await cachedResponse.arrayBuffer();
  return new Response(body, {
    status: cachedResponse.status,
    statusText: cachedResponse.statusText,
    headers,
  });
}

function parsePushPayload(rawText) {
  const fallback = {
    title: 'Wicket!',
    body: 'A wicket just fell in the match.',
    tag: 'wicket-alert',
    url: '/',
    matchId: 'demo',
    seq: null,
  };
  if (!rawText) return fallback;
  try {
    const data = JSON.parse(rawText);
    if (!data || typeof data !== 'object') return fallback;
    return {
      title: typeof data.title === 'string' && data.title ? data.title : fallback.title,
      body: typeof data.body === 'string' && data.body ? data.body : fallback.body,
      tag: typeof data.tag === 'string' && data.tag ? data.tag : fallback.tag,
      url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/',
      matchId: typeof data.matchId === 'string' ? data.matchId : 'demo',
      seq: typeof data.seq === 'number' ? data.seq : null,
    };
  } catch {
    return fallback;
  }
}

function chooseClickAction(clients, origin, targetUrl = '/') {
  const match = (clients || []).find((c) => {
    try {
      return new URL(c.url).origin === origin;
    } catch {
      return false;
    }
  });
  if (match) return { action: 'focus', client: match, url: targetUrl };
  return { action: 'open', url: targetUrl };
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
  self.addEventListener('push', (event) => {
    let text = '';
    try {
      text = event.data ? event.data.text() : '';
    } catch {
      text = '';
    }
    const payload = parsePushPayload(text);
    event.waitUntil(
      self.registration.showNotification(payload.title, {
        body: payload.body,
        tag: payload.tag,
        renotify: false,
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-72.png',
        data: { url: payload.url, matchId: payload.matchId, seq: payload.seq },
      })
    );
  });

  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const targetUrl = event.notification.data?.url || '/';
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
        const decision = chooseClickAction(windowClients, self.location.origin, targetUrl);
        if (decision.action === 'focus' && decision.client) {
          decision.client.focus?.();
          return decision.client.navigate?.(decision.url);
        }
        return self.clients.openWindow(decision.url);
      })
    );
  });
  self.addEventListener('install', (event) => {
    event.waitUntil(
      caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE_URLS))
    );
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(
      (async () => {
        const names = await caches.keys();
        await Promise.all(
          names
            .filter((n) => n.startsWith('kb-') && n !== SHELL_CACHE && n !== DATA_CACHE)
            .map((n) => caches.delete(n))
        );
        await self.clients.claim();
      })()
    );
  });

  self.addEventListener('message', (event) => {
    const data = event.data || {};
    if (data.type === 'SKIP_WAITING') {
      self.skipWaiting();
    } else if (data.type === 'CLEAR_DATA') {
      event.waitUntil(caches.delete(DATA_CACHE));
    } else if (data.type === 'CACHE_ASSETS' && Array.isArray(data.urls)) {
      event.waitUntil(
        caches.open(SHELL_CACHE).then(async (cache) => {
          for (const raw of data.urls) {
            try {
              const url = new URL(raw, self.location.origin);
              if (url.origin !== self.location.origin) continue;
              const existing = await cache.match(url.href);
              if (existing) continue;
              const res = await fetch(url.href);
              if (isCacheableResponse(res)) {
                await cache.put(url.href, res);
              }
            } catch {
              // ignore individual asset caching errors
            }
          }
        })
      );
    }
  });

  self.addEventListener('fetch', (event) => {
    const kind = classify(event.request, self.location.origin);
    if (kind === 'ignore') return;

    if (kind === 'navigate') {
      event.respondWith(
        (async () => {
          try {
            const res = await fetchWithTimeout(event.request, 3000);
            if (isCacheableResponse(res)) {
              const cache = await caches.open(SHELL_CACHE);
              await cache.put('/', res.clone());
            }
            return res;
          } catch {
            const cache = await caches.open(SHELL_CACHE);
            return (await cache.match('/')) || new Response('Offline', { status: 503 });
          }
        })()
      );
      return;
    }

    if (kind === 'asset') {
      event.respondWith(
        (async () => {
          const cache = await caches.open(SHELL_CACHE);
          const cached = await cache.match(event.request);
          if (cached) return cached;
          const res = await fetch(event.request);
          if (isCacheableResponse(res)) {
            await cache.put(event.request, res.clone());
          }
          return res;
        })()
      );
      return;
    }

    // kind === 'data': network-first with 4s timeout and cache fallback
    event.respondWith(
      (async () => {
        const cache = await caches.open(DATA_CACHE);
        try {
          const res = await fetchWithTimeout(event.request, 4000);
          if (isCacheableResponse(res)) {
            await cache.put(event.request.url.split('?')[0] === event.request.url ? event.request : event.request.url, res.clone());
            await trimCacheEntries(cache, MAX_DATA_ENTRIES);
          }
          return res;
        } catch {
          const cached = await cache.match(event.request);
          if (cached) return addFromCacheHeader(cached);
          return new Response(
            JSON.stringify({ error: 'offline', code: 'offline' }),
            {
              status: 503,
              headers: { 'Content-Type': 'application/json' },
            }
          );
        }
      })()
    );
  });
}

if (typeof module !== 'undefined') {
  module.exports = {
    VERSION,
    SHELL_CACHE,
    DATA_CACHE,
    MAX_DATA_ENTRIES,
    classify,
    isCacheableResponse,
    trimCacheEntries,
    parsePushPayload,
    chooseClickAction,
  };
}
