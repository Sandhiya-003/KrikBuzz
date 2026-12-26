import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createBallCache, createSingleFlightReplay } from '../src/ball-cache.js';
import { createSimulator } from '../src/simulator.js';
import { createSyncState } from '../src/ws-sync.js';

function makeBall(seq, cycle = 1) {
  return {
    type: 'ball',
    matchId: 'demo',
    seq,
    cycle,
    innings: 1,
    over: 0,
    ball: ((seq - 1) % 6) + 1,
    runs: 1,
    extra_type: null,
    wicket: false,
    batter: 'Virat Kohli',
    bowler: 'Mitchell Starc',
    commentary: null,
    legal: true,
  };
}

describe('ball-cache', () => {
  it('replays from cache accurately across since values and falls back at cache edge', () => {
    const cache = createBallCache({ maxSize: 5, matchId: 'demo' });
    cache.loadBalls([1, 2, 3, 4, 5, 6, 7].map((s) => makeBall(s)));

    // Ring buffer keeps most recent 5: seq 3..7
    assert.equal(cache.getSize(), 5);
    assert.equal(cache.getOldestSeq(), 3);
    assert.equal(cache.getMaxSeq(), 7);

    // Miss when since < oldestSeq - 1
    assert.deepEqual(cache.getSince('demo', 0), { hit: false });
    assert.deepEqual(cache.getSince('demo', 1), { hit: false });

    // Hit at exact edge: since === oldestSeq - 1 (2)
    const edge = cache.getSince('demo', 2);
    assert.equal(edge.hit, true);
    assert.deepEqual(edge.balls.map((b) => b.seq), [3, 4, 5, 6, 7]);

    // Hit mid-cache and at maxSeq
    assert.deepEqual(cache.getSince('demo', 5).balls.map((b) => b.seq), [6, 7]);
    assert.deepEqual(cache.getSince('demo', 7).balls, []);
    assert.deepEqual(cache.getSince('other', 5), { hit: false });
  });

  it('falls back when cache is non-contiguous', () => {
    const cache = createBallCache({ maxSize: 10, matchId: 'demo' });
    cache.loadBalls([makeBall(1), makeBall(2), makeBall(4)]);
    assert.equal(cache.isContiguous(), false);
    assert.deepEqual(cache.getSince('demo', 0), { hit: false });
  });

  it('handles current cycle balls cleanly across cycle changes', () => {
    const cache = createBallCache({ maxSize: 10, matchId: 'demo' });
    cache.loadBalls([makeBall(1, 1), makeBall(2, 1), makeBall(3, 2), makeBall(4, 2)]);
    const cur = cache.getCurrentCycleBalls('demo');
    assert.equal(cur.hit, true);
    assert.deepEqual(cur.balls.map((b) => b.seq), [3, 4]);

    // If oldest ball in cache is mid-cycle (no prior cycle boundary and seq > 1), fallback
    const cache2 = createBallCache({ maxSize: 2, matchId: 'demo' });
    cache2.loadBalls([makeBall(3, 2), makeBall(4, 2)]);
    assert.deepEqual(cache2.getCurrentCycleBalls('demo'), { hit: false });
  });

  it('delivers a live ball published during syncing exactly once in order', () => {
    const cache = createBallCache({ maxSize: 10, matchId: 'demo' });
    cache.loadBalls([makeBall(1), makeBall(2), makeBall(3)]);
    const sync = createSyncState(1);

    // Ball 4 arrives live while syncing
    sync.onLive(makeBall(4));
    const replay = cache.getSince('demo', 1);
    const out = [...sync.onReplay(replay.balls), ...sync.flush()];
    sync.goLive();

    assert.deepEqual(out.map((b) => b.seq), [2, 3, 4]);
  });

  it('never appends a ball to cache when the DB insert fails', async () => {
    const cache = createBallCache({ maxSize: 10, matchId: 'demo' });
    cache.loadBalls([]);
    const failingPool = {
      connect: async () => ({
        query: async (sql) => {
          if (sql.startsWith('INSERT')) throw new Error('disk full');
          return { rows: [] };
        },
        release: () => {},
      }),
    };
    const sim = createSimulator({
      poolImpl: failingPool,
      queryFn: async () => ({ rows: [{ max_seq: 0, max_cycle: 1, cnt: 0 }] }),
      withMatchLockFn: async () => {},
      commentaryImpl: {
        lookup: () => null,
        onBallPublishedWithoutCommentary: () => {},
        onCycleComplete: () => {},
      },
      ballCacheImpl: cache,
      retryBackoffMs: 0,
    });

    await assert.rejects(() => sim.bowlNext('demo'), /disk full/);
    assert.equal(cache.getSize(), 0);
  });

  it('shares a single query across 50 concurrent identical callers (single-flight)', async () => {
    const limiter = createSingleFlightReplay({ maxConcurrent: 3 });
    let calls = 0;
    const results = await Promise.all(
      Array.from({ length: 50 }, () =>
        limiter.run('demo:10', async () => {
          calls += 1;
          await new Promise((r) => setTimeout(r, 10));
          return [11, 12];
        })
      )
    );
    assert.equal(calls, 1);
    assert.equal(results.length, 50);
    assert.deepEqual(results[0], [11, 12]);
  });
});
