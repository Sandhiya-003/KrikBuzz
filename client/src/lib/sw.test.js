import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const swCode = fs.readFileSync(path.resolve(__dirname, '../../public/sw.js'), 'utf8');
const mod = { exports: {} };
vm.runInNewContext(swCode, { module: mod, exports: mod.exports, URL, Headers, Response, AbortController, setTimeout, clearTimeout });
const {
  classify,
  isCacheableResponse,
  trimCacheEntries,
} = mod.exports;

const ORIGIN = 'http://localhost:4000';

function req(path, { method = 'GET', mode = 'cors', headers = {} } = {}) {
  const full = path.startsWith('http') ? path : `${ORIGIN}${path}`;
  return {
    url: full,
    method,
    mode,
    headers: new Headers(headers),
  };
}

describe('sw classify()', () => {
  it('caches only public match data endpoints', () => {
    expect(classify(req('/api/matches'), ORIGIN)).toBe('data');
    expect(classify(req('/api/matches/demo/snapshot'), ORIGIN)).toBe('data');
    expect(classify(req('/api/matches/demo/scoreboard'), ORIGIN)).toBe('data');
    expect(classify(req('/api/matches/demo/balls?since=5'), ORIGIN)).toBe('data');
    expect(classify(req('/api/matches/demo/commentary?since=0'), ORIGIN)).toBe('data');
    // Public data endpoints still cache even if Authorization header is sent
    expect(
      classify(req('/api/matches/demo/snapshot', { headers: { Authorization: 'Bearer abc' } }), ORIGIN)
    ).toBe('data');
  });

  it('ignores auth, writes, chat, ask, predictions, leaderboard, health, simulate, ws, and cross-origin', () => {
    expect(classify(req('/api/auth/me'), ORIGIN)).toBe('ignore');
    expect(classify(req('/api/auth/login', { method: 'POST' }), ORIGIN)).toBe('ignore');
    expect(classify(req('/api/matches/demo/chat'), ORIGIN)).toBe('ignore');
    expect(classify(req('/api/matches/demo/ask', { method: 'POST' }), ORIGIN)).toBe('ignore');
    expect(classify(req('/api/matches/demo/predictions/open'), ORIGIN)).toBe('ignore');
    expect(classify(req('/api/matches/demo/leaderboard'), ORIGIN)).toBe('ignore');
    expect(classify(req('/api/matches/demo/simulate', { method: 'POST' }), ORIGIN)).toBe('ignore');
    expect(classify(req('/api/health'), ORIGIN)).toBe('ignore');
    expect(classify(req('/api/health/deep'), ORIGIN)).toBe('ignore');
    expect(classify(req('/ws?matchId=demo&since=0'), ORIGIN)).toBe('ignore');
    expect(
      classify(req('/api/matches/demo/snapshot', { headers: { Upgrade: 'websocket' } }), ORIGIN)
    ).toBe('ignore');
    expect(classify(req('https://example.com/api/matches'), ORIGIN)).toBe('ignore');
    expect(classify(req('/api/matches', { method: 'POST' }), ORIGIN)).toBe('ignore');
  });

  it('classifies static assets and navigate requests', () => {
    expect(classify(req('/assets/index-abc.js'), ORIGIN)).toBe('asset');
    expect(classify(req('/icons/icon-192.png'), ORIGIN)).toBe('asset');
    expect(classify(req('/players/virat-kohli.jpg'), ORIGIN)).toBe('asset');
    expect(classify(req('/manifest.webmanifest'), ORIGIN)).toBe('asset');
    expect(classify(req('/', { mode: 'navigate' }), ORIGIN)).toBe('navigate');
  });
});

describe('sw cache helpers', () => {
  it('only caches 200 basic responses', () => {
    expect(isCacheableResponse({ status: 200, type: 'basic' })).toBe(true);
    expect(isCacheableResponse({ status: 201, type: 'basic' })).toBe(false);
    expect(isCacheableResponse({ status: 404, type: 'basic' })).toBe(false);
    expect(isCacheableResponse({ status: 200, type: 'opaque' })).toBe(false);
    expect(isCacheableResponse({ status: 200, type: 'cors' })).toBe(false);
  });

  it('trims cache entries to maxEntries keeping newest', async () => {
    const store = Array.from({ length: 35 }, (_, i) => `url-${i}`);
    const fakeCache = {
      keys: async () => [...store],
      delete: async (k) => {
        const idx = store.indexOf(k);
        if (idx >= 0) store.splice(idx, 1);
      },
    };
    await trimCacheEntries(fakeCache, 30);
    expect(store.length).toBe(30);
    expect(store[0]).toBe('url-5');
    expect(store[29]).toBe('url-34');
  });
});
