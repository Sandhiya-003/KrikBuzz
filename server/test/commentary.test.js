import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCommentaryOrchestrator } from '../src/commentary.js';
import { fingerprint } from '../src/commentary-logic.js';

function makeDelivery(pos) {
  return {
    innings: 1,
    over: Math.floor(pos / 6),
    ball: (pos % 6) + 1,
    runs: pos % 2 === 0 ? 4 : 1,
    extra_type: null,
    wicket: false,
    batter: 'Virat Kohli',
    bowler: 'Mitchell Starc',
  };
}

describe('commentary orchestrator', () => {
  it('returns cached position synchronously and publishes late commentary once per seq', async () => {
    const script = [makeDelivery(0), makeDelivery(1)];
    const fp0 = fingerprint(0, script[0]);
    const cacheStore = new Map([[fp0, 'Cached line for ball zero!']]);
    const dbCalls = [];
    const published = [];

    const fakeCache = {
      load: async () => {},
      get: (pos, d) => cacheStore.get(fingerprint(pos, d)) ?? null,
      put: (pos, d, text) => cacheStore.set(fingerprint(pos, d), text),
    };

    const orch = createCommentaryOrchestrator({
      queryFn: async (sql, params) => {
        dbCalls.push({ sql, params });
        return { rows: [] };
      },
      hubPub: (_matchId, msg) => published.push(msg),
      cacheImpl: fakeCache,
      batchGen: {
        isBreakerOpen: () => false,
        run: async (items) => {
          const map = new Map();
          for (const it of items) {
            map.set(it.id, 'Virat Kohli drives Mitchell Starc cleanly.');
          }
          return { map, skipped: false };
        },
      },
      getEnabled: () => true,
      getApiKey: () => 'fake-key',
    });

    await orch.init({ script, matchId: 'demo' });
    await new Promise((r) => setTimeout(r, 20));

    // Cached position 0 returns synchronously
    assert.equal(orch.lookup(0, script[0]), 'Cached line for ball zero!');

    // Uncached scenario with fresh orchestrator where warmUp hasn't populated pos 1 yet
    const published2 = [];
    const orch2 = createCommentaryOrchestrator({
      queryFn: async () => ({ rows: [] }),
      hubPub: (_matchId, msg) => published2.push(msg),
      cacheImpl: {
        load: async () => {},
        get: () => null,
        put: () => {},
      },
      batchGen: {
        isBreakerOpen: () => false,
        run: async (items) => {
          const map = new Map();
          for (const it of items) {
            map.set(it.id, 'Virat Kohli drives Mitchell Starc cleanly.');
          }
          return { map, skipped: false };
        },
      },
      getEnabled: () => true,
      getApiKey: () => 'fake-key',
    });

    await orch2.init({ script: [makeDelivery(0)], matchId: 'demo' });
    // Even if called multiple times for same seq, resolves once
    orch2.onBallPublishedWithoutCommentary({ seq: 5, position: 0, delivery: makeDelivery(0) });
    orch2.onBallPublishedWithoutCommentary({ seq: 5, position: 0, delivery: makeDelivery(0) });
    await new Promise((r) => setTimeout(r, 30));

    const forSeq5 = published2.filter((m) => m.seq === 5 && m.type === 'commentary');
    assert.equal(forSeq5.length, 1);
    orch.stop();
    orch2.stop();
  });

  it('safety net issues template line after 15s and handles disabled/no-key/throwing Gemini safely', async () => {
    const timers = [];
    const published = [];

    const orch = createCommentaryOrchestrator({
      queryFn: async () => ({ rows: [] }),
      hubPub: (_matchId, msg) => published.push(msg),
      cacheImpl: { load: async () => {}, get: () => null, put: () => {} },
      batchGen: {
        isBreakerOpen: () => false,
        run: async () => {
          throw new Error('Gemini exploded');
        },
      },
      setTimer: (fn, ms) => {
        const handle = { fn, ms };
        timers.push(handle);
        return handle;
      },
      clearTimer: () => {},
      getEnabled: () => true,
      getApiKey: () => 'k',
    });

    const d = makeDelivery(0);
    await orch.init({ script: [d], matchId: 'demo' });

    assert.equal(orch.lookup(0, d), null);
    orch.onBallPublishedWithoutCommentary({ seq: 10, position: 0, delivery: d });

    // Trigger the 15s safety net timer
    const safety = timers.find((t) => t.ms === 15_000);
    assert.ok(safety);
    await safety.fn();
    assert.equal(published.some((m) => m.seq === 10 && m.type === 'commentary'), true);

    // No API key -> template line immediately
    const publishedNoKey = [];
    const orchNoKey = createCommentaryOrchestrator({
      queryFn: async () => ({ rows: [] }),
      hubPub: (_matchId, msg) => publishedNoKey.push(msg),
      cacheImpl: { load: async () => {}, get: () => null, put: () => {} },
      getEnabled: () => false,
      getApiKey: () => '',
    });
    await orchNoKey.init({ script: [d], matchId: 'demo' });
    orchNoKey.onBallPublishedWithoutCommentary({ seq: 11, position: 0, delivery: d });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(publishedNoKey.some((m) => m.seq === 11 && m.type === 'commentary'), true);
    orch.stop();
    orchNoKey.stop();
  });
});
