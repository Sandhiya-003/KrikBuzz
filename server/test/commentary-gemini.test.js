import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateBatch, createBatchGenerator } from '../src/commentary-gemini.js';

const sampleItems = [
  {
    id: 0,
    facts: {
      over: 1,
      ball: 1,
      batter: 'Rohit Sharma',
      bowler: 'Mitchell Starc',
      runs: 4,
      batRuns: 4,
      extra_type: null,
      wicket: false,
    },
  },
];

describe('commentary-gemini', () => {
  it('generateBatch handles success, HTTP 500, malformed JSON, empty candidates, safety block, timeout, and header key', async () => {
    let capturedUrl = '';
    let capturedHeaders = {};
    const ok = await generateBatch(sampleItems, {
      apiKey: 'secret-key-xyz',
      model: 'gemini-test',
      fetchImpl: async (url, opts) => {
        capturedUrl = url;
        capturedHeaders = opts.headers;
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify([{ id: 0, line: 'Rohit Sharma drives Mitchell Starc for four!' }]) }],
                },
              },
            ],
          }),
        };
      },
    });
    assert.equal(ok.get(0), 'Rohit Sharma drives Mitchell Starc for four!');
    assert.equal(capturedUrl.includes('secret-key-xyz'), false);
    assert.equal(capturedHeaders['x-goog-api-key'], 'secret-key-xyz');

    const http500 = await generateBatch(sampleItems, {
      apiKey: 'k',
      fetchImpl: async () => ({ ok: false, status: 500 }),
    });
    assert.equal(http500.size, 0);

    const badJson = await generateBatch(sampleItems, {
      apiKey: 'k',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'bad' }] } }] }),
      }),
    });
    assert.equal(badJson.size, 0);

    const emptyCand = await generateBatch(sampleItems, {
      apiKey: 'k',
      fetchImpl: async () => ({ ok: true, json: async () => ({ candidates: [] }) }),
    });
    assert.equal(emptyCand.size, 0);

    const safety = await generateBatch(sampleItems, {
      apiKey: 'k',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ candidates: [{ finishReason: 'SAFETY' }] }),
      }),
    });
    assert.equal(safety.size, 0);

    const timedOut = await generateBatch(sampleItems, {
      apiKey: 'k',
      timeoutMs: 20,
      fetchImpl: (_url, opts) =>
        new Promise((_resolve, reject) => {
          opts.signal.addEventListener('abort', () => reject(new Error('Aborted')));
        }),
    });
    assert.equal(timedOut.size, 0);
  });

  it('breaker opens after 5 failures, skips for 120s, and retries after', async () => {
    let t = 1000;
    const gen = createBatchGenerator({ now: () => t, failureThreshold: 5, cooldownMs: 120_000 });
    let calls = 0;
    const failFetch = async () => {
      calls += 1;
      return { ok: false, status: 500 };
    };

    for (let i = 0; i < 5; i++) {
      const r = await gen.run(sampleItems, { apiKey: 'k', fetchImpl: failFetch });
      assert.equal(r.skipped, false);
      assert.equal(r.map.size, 0);
    }
    assert.equal(calls, 5);
    assert.equal(gen.isBreakerOpen(), true);

    t += 60_000;
    const skipped = await gen.run(sampleItems, { apiKey: 'k', fetchImpl: failFetch });
    assert.equal(skipped.skipped, true);
    assert.equal(calls, 5);

    t += 60_001;
    assert.equal(gen.isBreakerOpen(), false);
    await gen.run(sampleItems, { apiKey: 'k', fetchImpl: failFetch });
    assert.equal(calls, 6);
  });
});
