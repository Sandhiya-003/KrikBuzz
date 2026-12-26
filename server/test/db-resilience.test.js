import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { queryWithRetry, isRetryableDbError, withTimeout } from '../src/db.js';
import { createSimulator } from '../src/simulator.js';

const tinyScript = [
  { innings: 1, over: 0, ball: 1, runs: 1, extra_type: null, wicket: false, batter: 'A', bowler: 'B' },
  { innings: 1, over: 0, ball: 2, runs: 2, extra_type: null, wicket: false, batter: 'A', bowler: 'B' },
  { innings: 1, over: 0, ball: 3, runs: 0, extra_type: null, wicket: false, batter: 'A', bowler: 'B' },
];

const noopCommentary = {
  lookup: () => 'ok',
  onBallPublishedWithoutCommentary: () => {},
  onCycleComplete: () => {},
};

function createFakeClock(startMs = 0) {
  let time = startMs;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => time,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { id, fn, at: time + ms });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
    async advanceBy(ms) {
      const target = time + ms;
      while (true) {
        let earliest = null;
        for (const t of timers.values()) {
          if (t.at <= target && (!earliest || t.at < earliest.at)) earliest = t;
        }
        if (!earliest) break;
        time = earliest.at;
        timers.delete(earliest.id);
        await earliest.fn();
      }
      if (target > time) time = target;
    },
  };
}

describe('db resilience', () => {
  it('recognizes retryable connection errors', () => {
    assert.equal(isRetryableDbError(Object.assign(new Error('reset'), { code: 'ECONNRESET' })), true);
    assert.equal(isRetryableDbError(Object.assign(new Error('shutdown'), { code: '57P01' })), true);
    assert.equal(isRetryableDbError(new Error('Connection terminated unexpectedly')), true);
    assert.equal(isRetryableDbError(Object.assign(new Error('dup'), { code: '23505' })), false);
  });

  it('retries once on connection error and succeeds', async () => {
    let calls = 0;
    const fakePool = {
      async query() {
        calls += 1;
        if (calls === 1) {
          const err = new Error('Connection terminated');
          err.code = 'ECONNRESET';
          throw err;
        }
        return { rows: [{ ok: 1 }] };
      },
    };
    const res = await queryWithRetry('SELECT 1', [], { poolImpl: fakePool, maxRetries: 1, backoffMs: 0 });
    assert.equal(calls, 2);
    assert.deepEqual(res.rows, [{ ok: 1 }]);
  });

  it('does not retry non-retryable errors', async () => {
    let calls = 0;
    const fakePool = {
      async query() {
        calls += 1;
        const err = new Error('duplicate key');
        err.code = '23505';
        throw err;
      },
    };
    await assert.rejects(
      () => queryWithRetry('INSERT INTO x', [], { poolImpl: fakePool, maxRetries: 1, backoffMs: 0 }),
      /duplicate key/
    );
    assert.equal(calls, 1);
  });

  it('withTimeout rejects a hung promise', async () => {
    await assert.rejects(
      () => withTimeout(new Promise(() => {}), 30, 'hung query'),
      /timed out/
    );
  });

  it('retries simulator insert on connection error, recovers on UNIQUE(match_id, seq), and always releases clients', async () => {
    const rows = [];
    const released = [];
    let connectCount = 0;

    const queryFn = async (text, params = []) => {
      if (text.includes('MAX(seq)')) return { rows: [{ max_seq: 0, max_cycle: 1 }] };
      if (text.includes('COUNT(*)')) return { rows: [{ cnt: 0 }] };
      if (text.includes('WHERE match_id = $1 AND seq = $2')) {
        return { rows: rows.filter((r) => r.match_id === params[0] && r.seq === params[1]) };
      }
      throw new Error(`Unexpected query: ${text}`);
    };

    const poolImpl = {
      async connect() {
        const attempt = ++connectCount;
        return {
          async query(text, params = []) {
            if (text === 'BEGIN' || text === 'ROLLBACK') return { rows: [] };
            if (text.includes('pg_advisory_xact_lock')) return { rows: [] };
            if (text.startsWith('INSERT INTO balls')) {
              const [match_id, seq, cycle, innings, over, ball, runs, extra_type, wicket, batter, bowler, commentary] = params;
              if (attempt === 1) {
                // First insert actually lands in DB, then socket drops before COMMIT response
                rows.push({ match_id, seq, cycle, innings, over, ball, runs, extra_type, wicket, batter, bowler, commentary });
                return { rows: [rows[0]] };
              }
              // Second attempt hits UNIQUE(match_id, seq)
              const err = new Error('duplicate key value violates unique constraint');
              err.code = '23505';
              throw err;
            }
            if (text === 'COMMIT') {
              if (attempt === 1) {
                const err = new Error('Connection terminated unexpectedly');
                err.code = 'ECONNRESET';
                throw err;
              }
              return { rows: [] };
            }
            return { rows: [] };
          },
          release(err) {
            released.push({ attempt, hadErr: Boolean(err) });
          },
        };
      },
    };

    const sim = createSimulator({
      poolImpl,
      queryFn,
      withMatchLockFn: async () => {},
      script: tinyScript,
      scoreOverFn: async () => {},
      commentaryImpl: noopCommentary,
      hubImpl: { publish: () => {} },
      retryBackoffMs: 0,
      dbTimeoutMs: 1000,
    });

    const msg = await sim.bowlNext('demo');
    assert.equal(msg.seq, 1);
    assert.equal(connectCount, 2);
    assert.equal(released.length, 2);
    assert.equal(released[0].hadErr, true);
    assert.equal(released[1].hadErr, false);
    assert.equal(sim.getState().lastSeq, 1);
    assert.equal(sim.getState().position, 1);
  });

  it('times out a hung simulator insert without advancing seq/position and continues without burst', async () => {
    const clock = createFakeClock(0);
    const errors = [];
    const published = [];
    let attempt = 0;

    const queryFn = async (text) => {
      if (text.includes('MAX(seq)')) return { rows: [{ max_seq: 0, max_cycle: 1 }] };
      if (text.includes('COUNT(*)')) return { rows: [{ cnt: 0 }] };
      throw new Error(`Unexpected query: ${text}`);
    };

    const poolImpl = {
      async connect() {
        const myAttempt = ++attempt;
        return {
          async query(text, params = []) {
            if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') return { rows: [] };
            if (text.includes('pg_advisory_xact_lock')) return { rows: [] };
            if (text.startsWith('INSERT INTO balls')) {
              if (myAttempt === 1) {
                // Hang forever on first attempt
                return new Promise(() => {});
              }
              const [match_id, seq, cycle, innings, over, ball, runs, extra_type, wicket, batter, bowler, commentary] = params;
              return { rows: [{ match_id, seq, cycle, innings, over, ball, runs, extra_type, wicket, batter, bowler, commentary }] };
            }
            return { rows: [] };
          },
          release() {},
        };
      },
    };

    const sim = createSimulator({
      poolImpl,
      queryFn,
      withMatchLockFn: async () => {},
      script: tinyScript,
      scoreOverFn: async () => {},
      commentaryImpl: noopCommentary,
      hubImpl: { publish: (_m, msg) => published.push({ seq: msg.seq, at: clock.now() }) },
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      errorFn: (m) => errors.push(String(m)),
      getBallIntervalMs: () => '2500',
      clampBallInterval: true,
      getIdlePauseMs: () => 0,
      dbTimeoutMs: 50,
      retryBackoffMs: 0,
    });

    // Direct test: hung insert rejects with timeout and does NOT advance seq/position
    await assert.rejects(() => sim.bowlNext('demo'), /timed out/);
    assert.equal(sim.getState().lastSeq, 0);
    assert.equal(sim.getState().position, 0);
    assert.equal(published.length, 0);

    // Next ball succeeds cleanly with seq=1 (no gap, no skipped seq)
    sim.start();
    await clock.advanceBy(5_500);
    sim.stop();
    assert.equal(published.length, 2);
    assert.equal(published[0].seq, 1);
    assert.equal(published[1].seq, 2);
    assert.ok(published[1].at - published[0].at >= 2500 * 0.8);
  });
});
