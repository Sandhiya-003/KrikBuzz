import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyQuestion, createAskClassifier } from '../src/ask-gemini.js';

describe('ask-gemini', () => {
  it('classifyQuestion handles valid enum, HTTP 500, malformed JSON, empty candidates, safety, timeout, header key, and delimiters', async () => {
    let capturedUrl = '';
    let capturedHeaders = {};
    let capturedBody = '';

    const ok = await classifyQuestion('Who is top scorer?', {
      apiKey: 'secret-ask-key',
      model: 'gemini-test',
      fetchImpl: async (url, opts) => {
        capturedUrl = url;
        capturedHeaders = opts.headers;
        capturedBody = opts.body;
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: '{"intent":"top_scorer","innings":null,"player":null}' }] } }],
          }),
        };
      },
    });
    assert.deepEqual(ok, { intent: 'top_scorer', innings: null, player: null });
    assert.equal(capturedUrl.includes('secret-ask-key'), false);
    assert.equal(capturedHeaders['x-goog-api-key'], 'secret-ask-key');
    assert.ok(capturedBody.includes('Question:\\n\\"\\"\\"\\nWho is top scorer?\\n\\"\\"\\"'));

    assert.equal(await classifyQuestion('hi', { apiKey: 'k', fetchImpl: async () => ({ ok: false, status: 500 }) }), null);
    assert.equal(
      await classifyQuestion('hi', {
        apiKey: 'k',
        fetchImpl: async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'bad' }] } }] }) }),
      }),
      null
    );
    assert.equal(
      await classifyQuestion('hi', { apiKey: 'k', fetchImpl: async () => ({ ok: true, json: async () => ({ candidates: [] }) }) }),
      null
    );
    assert.equal(
      await classifyQuestion('hi', {
        apiKey: 'k',
        fetchImpl: async () => ({ ok: true, json: async () => ({ candidates: [{ finishReason: 'SAFETY' }] }) }),
      }),
      null
    );
    assert.equal(
      await classifyQuestion('hi', {
        apiKey: 'k',
        timeoutMs: 20,
        fetchImpl: (_url, opts) =>
          new Promise((_resolve, reject) => {
            opts.signal.addEventListener('abort', () => reject(new Error('Aborted')));
          }),
      }),
      null
    );
  });

  it('enforces concurrency cap and circuit breaker with fake clock', async () => {
    let t = 1000;
    const classify = createAskClassifier({ now: () => t, maxInFlight: 5, failureThreshold: 5, cooldownMs: 60_000 });

    let release;
    const gate = new Promise((r) => {
      release = r;
    });
    let calls = 0;
    const hangFetch = async () => {
      calls += 1;
      await gate;
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"intent":"current_score"}' }] } }] }) };
    };

    const pending = Array.from({ length: 5 }, () => classify('score', { apiKey: 'k', fetchImpl: hangFetch }));
    const sixth = await classify('score', { apiKey: 'k', fetchImpl: hangFetch });
    assert.equal(sixth, null);
    assert.equal(calls, 5);
    release();
    await Promise.all(pending);

    let failCalls = 0;
    const failFetch = async () => {
      failCalls += 1;
      return { ok: false, status: 500 };
    };
    for (let i = 0; i < 5; i++) {
      assert.equal(await classify('score', { apiKey: 'k', fetchImpl: failFetch }), null);
    }
    assert.equal(failCalls, 5);

    t += 30_000;
    assert.equal(await classify('score', { apiKey: 'k', fetchImpl: failFetch }), null);
    assert.equal(failCalls, 5);

    t += 30_001;
    await classify('score', { apiKey: 'k', fetchImpl: failFetch });
    assert.equal(failCalls, 6);
  });
});
