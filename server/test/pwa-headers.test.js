import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
const { server } = await import('../src/index.js');

let baseUrl;

describe('pwa static headers and fallback', () => {
  before(async () => {
    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('serves /sw.js with no-cache, no-store and JS content type', async () => {
    const res = await fetch(`${baseUrl}/sw.js`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/javascript/i);
    assert.match(res.headers.get('cache-control') || '', /no-cache/i);
    assert.match(res.headers.get('cache-control') || '', /no-store/i);
    const csp = res.headers.get('content-security-policy') || '';
    assert.match(csp, /worker-src 'self'/);
    assert.match(csp, /manifest-src 'self'/);
  });

  it('serves /manifest.webmanifest with manifest content type', async () => {
    const res = await fetch(`${baseUrl}/manifest.webmanifest`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/manifest\+json/i);
  });

  it('returns 404 (not HTML) for missing /assets/* files', async () => {
    const res = await fetch(`${baseUrl}/assets/does-not-exist-xyz.js`);
    assert.equal(res.status, 404);
    assert.doesNotMatch(res.headers.get('content-type') || '', /text\/html/i);
  });
});
