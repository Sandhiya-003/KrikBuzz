import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeForMatching,
  wordListCheck,
  isLinkBlocked,
  geminiCheck,
  createModerator,
} from '../src/moderation.js';

describe('moderation', () => {
  it('blocks sentinel zzblockedzz across evasion variants and allows clean cricket sentences', () => {
    const blockedCases = [
      'zzblockedzz',
      'ZZBLOCKEDZZ',
      'z z b l o c k e d z z',
      'z.z.b.l.o.c.k.e.d.z.z',
      'zzbl0ck3dzz',
      'zzzzblockedzzzz',
    ];
    for (const msg of blockedCases) {
      assert.equal(wordListCheck(msg).blocked, true, `Expected blocked: ${msg}`);
    }

    const cleanCases = [
      'What a six!',
      'Kohli is on fire',
      'bowler is rubbish today',
      'class',
      'assess',
      'Scunthorpe',
    ];
    for (const msg of cleanCases) {
      assert.equal(wordListCheck(msg).blocked, false, `Expected clean: ${msg}`);
      assert.equal(isLinkBlocked(msg), false, `Expected no link block: ${msg}`);
    }
  });

  it('blocks URLs and allows decimal overs like 5.5 overs', () => {
    assert.equal(isLinkBlocked('check https://spam.example.com/win'), true);
    assert.equal(isLinkBlocked('visit www.example.com now'), true);
    assert.equal(isLinkBlocked('go to evil.co/phish'), true);
    assert.equal(isLinkBlocked('5.5 overs bowled so far'), false);
    assert.equal(normalizeForMatching('HeLLo').spaced, 'hello');
  });

  it('geminiCheck handles abusive true/false, errors, bad JSON, safety block, timeout, and header key', async () => {
    let capturedUrl = '';
    let capturedHeaders = {};
    const okAbusive = await geminiCheck('bad msg', {
      apiKey: 'secret-key-123',
      model: 'gemini-test',
      fetchImpl: async (url, opts) => {
        capturedUrl = url;
        capturedHeaders = opts.headers;
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: '{"abusive":true,"category":"harassment"}' }] } }],
          }),
        };
      },
    });
    assert.deepEqual(okAbusive, { abusive: true, category: 'harassment' });
    assert.equal(capturedUrl.includes('secret-key-123'), false);
    assert.equal(capturedHeaders['x-goog-api-key'], 'secret-key-123');

    const okClean = await geminiCheck('nice shot', {
      apiKey: 'k',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '{"abusive":false,"category":"none"}' }] } }],
        }),
      }),
    });
    assert.deepEqual(okClean, { abusive: false, category: 'none' });

    const http500 = await geminiCheck('hi', {
      apiKey: 'k',
      fetchImpl: async () => ({ ok: false, status: 500 }),
    });
    assert.equal(http500.abusive, null);

    const badJson = await geminiCheck('hi', {
      apiKey: 'k',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] }),
      }),
    });
    assert.equal(badJson.abusive, null);

    const emptyCand = await geminiCheck('hi', {
      apiKey: 'k',
      fetchImpl: async () => ({ ok: true, json: async () => ({ candidates: [] }) }),
    });
    assert.equal(emptyCand.abusive, null);

    const safetyBlocked = await geminiCheck('hi', {
      apiKey: 'k',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ candidates: [{ finishReason: 'SAFETY' }] }),
      }),
    });
    assert.equal(safetyBlocked.abusive, null);

    const timedOut = await geminiCheck('hi', {
      apiKey: 'k',
      timeoutMs: 20,
      fetchImpl: (_url, opts) =>
        new Promise((_resolve, reject) => {
          opts.signal.addEventListener('abort', () => reject(new Error('Aborted')));
        }),
    });
    assert.equal(timedOut.abusive, null);
  });

  it('enforces concurrency cap and circuit breaker with fake clock', async () => {
    let t = 1000;
    const mod = createModerator({ now: () => t, maxInFlight: 5, failureThreshold: 5, cooldownMs: 60_000 });

    // Concurrency cap: 5 hanging calls, 6th skips Gemini immediately
    let calls = 0;
    let release;
    const gate = new Promise((r) => {
      release = r;
    });
    const hangingFetch = async () => {
      calls += 1;
      await gate;
      return {
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: '{"abusive":false,"category":"none"}' }] } }] }),
      };
    };

    const pending = Array.from({ length: 5 }, () => mod('hello', { apiKey: 'k', fetchImpl: hangingFetch }));
    const sixth = await mod('hello', { apiKey: 'k', fetchImpl: hangingFetch });
    assert.deepEqual(sixth, { allowed: true, source: 'unavailable' });
    assert.equal(calls, 5);
    release();
    await Promise.all(pending);

    // Circuit breaker: 5 consecutive failures open circuit for 60s
    let failCalls = 0;
    const failFetch = async () => {
      failCalls += 1;
      return { ok: false, status: 500 };
    };
    for (let i = 0; i < 5; i++) {
      const r = await mod('hello', { apiKey: 'k', fetchImpl: failFetch });
      assert.deepEqual(r, { allowed: true, source: 'unavailable' });
    }
    assert.equal(failCalls, 5);

    // During 60s cooldown, fetchImpl is NOT called
    t += 30_000;
    await mod('hello', { apiKey: 'k', fetchImpl: failFetch });
    assert.equal(failCalls, 5);

    // After 60s cooldown, Gemini is retried
    t += 30_001;
    await mod('hello', { apiKey: 'k', fetchImpl: failFetch });
    assert.equal(failCalls, 6);
  });

  it('moderate skips Gemini on wordlist block and fails open when unavailable or no key', async () => {
    const mod = createModerator();
    let called = false;
    const spyFetch = async () => {
      called = true;
      return { ok: true, json: async () => ({}) };
    };

    const wl = await mod('this has zzblockedzz', { apiKey: 'k', fetchImpl: spyFetch });
    assert.deepEqual(wl, { allowed: false, source: 'wordlist' });
    assert.equal(called, false);

    const noKey = await mod('clean message', { apiKey: '', fetchImpl: spyFetch });
    assert.deepEqual(noKey, { allowed: true, source: 'unavailable' });
    assert.equal(called, false);

    const geminiBlocked = await mod('clean words but abusive', {
      apiKey: 'k',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '{"abusive":true,"category":"abuse"}' }] } }],
        }),
      }),
    });
    assert.deepEqual(geminiBlocked, { allowed: false, source: 'gemini' });
  });
});
