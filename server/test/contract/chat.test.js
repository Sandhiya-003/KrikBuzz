import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { api, assertErrorShape, signupFan, openWs, teardown } from './helpers.js';

describe('contract: chat', () => {
  after(teardown);

  it('validates text, enforces rate limit, blocks moderation terms, and fans out over WS', async () => {
    const noTok = await api('POST', '/api/matches/demo/chat', { body: { text: 'hi' } });
    assert.equal(noTok.status, 401);
    assertErrorShape(noTok);

    const [fanA, fanB] = await Promise.all([signupFan('ChatC1'), signupFan('ChatC2')]);

    for (const text of ['', '   ', 'a'.repeat(281), 123]) {
      const r = await api('POST', '/api/matches/demo/chat', { token: fanA.token, body: { text } });
      assert.equal(r.status, 400);
      assertErrorShape(r);
    }

    const ws = await openWs('/ws?matchId=demo&since=0');
    await ws.waitFor((m) => m.type === 'synced');

    for (let i = 1; i <= 5; i++) {
      const r = await api('POST', '/api/matches/demo/chat', {
        token: fanA.token,
        body: { text: `Contract msg ${i}` },
      });
      assert.equal(r.status, 201);
      const chatMsg = await ws.waitFor((m) => m.type === 'chat' && m.id === r.json.message.id, 1500);
      assert.equal(chatMsg.text, `Contract msg ${i}`);
    }

    const sixth = await api('POST', '/api/matches/demo/chat', {
      token: fanA.token,
      body: { text: 'Too fast' },
    });
    assert.equal(sixth.status, 429);
    assertErrorShape(sixth);
    assert.ok(sixth.headers.get('retry-after'));
    assert.ok(typeof sixth.json.retryAfterMs === 'number');

    // Fan B unaffected
    const bOk = await api('POST', '/api/matches/demo/chat', {
      token: fanB.token,
      body: { text: 'Fan B ok' },
    });
    assert.equal(bOk.status, 201);

    // Moderation blocks sentinel and URL
    const sentinel = await api('POST', '/api/matches/demo/chat', {
      token: fanB.token,
      body: { text: 'this has zzblockedzz here' },
    });
    assert.equal(sentinel.status, 422);
    assert.equal(sentinel.json.code, 'moderation_blocked');

    const urlMsg = await api('POST', '/api/matches/demo/chat', {
      token: fanB.token,
      body: { text: 'visit https://evil.example.com/spam' },
    });
    assert.equal(urlMsg.status, 422);
    assert.equal(urlMsg.json.code, 'moderation_blocked');

    const hist = await api('GET', '/api/matches/demo/chat?limit=50');
    assert.equal(hist.status, 200);
    assert.ok(!hist.json.messages.some((m) => m.text.includes('zzblockedzz')));
    for (const m of hist.json.messages) {
      assert.equal('email' in m, false);
    }

    ws.close();
    await ws.waitForClose();
  });
});
