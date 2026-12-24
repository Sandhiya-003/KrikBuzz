import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { api, assertErrorShape, signupFan, teardown } from './helpers.js';

describe('contract: ask', () => {
  after(teardown);

  it('validates input, answers canonical questions, refuses unsupported, and rate limits at 11th request', async () => {
    const noTok = await api('POST', '/api/matches/demo/ask', { body: { question: "What's the score?" } });
    assert.equal(noTok.status, 401);
    assertErrorShape(noTok);

    const fan = await signupFan('AskC1');

    for (const question of ['', '   ', 'a'.repeat(201), 42]) {
      const r = await api('POST', '/api/matches/demo/ask', { token: fan.token, body: { question } });
      assert.equal(r.status, 400);
      assertErrorShape(r);
    }

    const unknown = await api('POST', '/api/matches/nope/ask', {
      token: fan.token,
      body: { question: "What's the score?" },
    });
    assert.equal(unknown.status, 404);
    assertErrorShape(unknown);

    const refusal = await api('POST', '/api/matches/demo/ask', {
      token: fan.token,
      body: { question: 'Who will win?' },
    });
    assert.equal(refusal.status, 200);
    assert.equal(refusal.json.answer, 'I cannot answer that from the match data.');

    for (let i = 0; i < 9; i++) {
      const r = await api('POST', '/api/matches/demo/ask', {
        token: fan.token,
        body: { question: "What's the score?" },
      });
      assert.equal(r.status, 200);
    }

    const eleventh = await api('POST', '/api/matches/demo/ask', {
      token: fan.token,
      body: { question: "What's the score?" },
    });
    assert.equal(eleventh.status, 429);
    assertErrorShape(eleventh);
    assert.ok(eleventh.headers.get('retry-after'));
  });
});
