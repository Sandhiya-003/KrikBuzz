import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { api, assertErrorShape, teardown } from './helpers.js';

describe('contract: health', () => {
  after(teardown);

  it('GET /api/health returns exactly { status: ok } with no X-Powered-By', async () => {
    const res = await api('GET', '/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, { status: 'ok' });
    assert.equal(res.headers.get('x-powered-by'), null);
  });

  it('unknown /api route returns JSON 404', async () => {
    const res = await api('GET', '/api/does-not-exist');
    assert.equal(res.status, 404);
    assertErrorShape(res);
  });
});
