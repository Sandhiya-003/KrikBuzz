import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSimulator } from '../src/simulator.js';
import { createCommentaryOrchestrator } from '../src/commentary.js';

process.env.NODE_ENV = 'test';
const { isActivityPath } = await import('../src/index.js');

function createFakeClock(startMs = 1_000_000) {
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
    clearTimer: (id) => {
      timers.delete(id);
    },
    pendingCount: () => timers.size,
    nextDelay: () => {
      let min = Infinity;
      for (const t of timers.values()) {
        if (t.at - time < min) min = t.at - time;
      }
      return min;
    },
    async advanceBy(ms) {
      const target = time + ms;
      while (true) {
        let earliest = null;
        for (const t of timers.values()) {
          if (t.at <= target && (!earliest || t.at < earliest.at)) {
            earliest = t;
          }
        }
        if (!earliest) break;
        time = earliest.at;
        timers.delete(earliest.id);
        await earliest.fn();
      }
      time = target;
    },
  };
}

function createFakeDb(script) {
  let rows = [];
  let queryCalls = 0;

  const queryFn = async (text, params = []) => {
    queryCalls += 1;
    if (text.includes('MAX(seq)')) {
      const maxSeq = rows.reduce((m, r) => Math.max(m, r.seq), 0);
      const maxCycle = rows.reduce((m, r) => Math.max(m, r.cycle), 1);
      return { rows: [{ max_seq: maxSeq, max_cycle: maxCycle }] };
    }
    if (text.includes('COUNT(*)')) {
      const [, cycle] = params;
      const cnt = rows.filter((r) => r.cycle === cycle).length;
      return { rows: [{ cnt }] };
    }
    throw new Error(`Unexpected query: ${text}`);
  };

  const poolImpl = {
    async connect() {
      return {
        async query(text, params = []) {
          queryCalls += 1;
          if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') {
            return { rows: [] };
          }
          if (text.includes('pg_advisory_xact_lock')) {
            return { rows: [] };
          }
          if (text.startsWith('INSERT INTO balls')) {
            const [
              match_id,
              seq,
              cycle,
              innings,
              over,
              ball,
              runs,
              extra_type,
              wicket,
              batter,
              bowler,
              commentary,
            ] = params;
            const row = {
              match_id,
              seq,
              cycle,
              innings,
              over,
              ball,
              runs,
              extra_type,
              wicket,
              batter,
              bowler,
              commentary,
            };
            rows.push(row);
            return { rows: [row] };
          }
          if (text.startsWith('DELETE FROM balls')) {
            return { rows: [] };
          }
          throw new Error(`Unexpected client query: ${text}`);
        },
        release() {},
      };
    },
  };

  return {
    poolImpl,
    queryFn,
    withMatchLockFn: async () => {},
    getRows: () => rows,
    getQueryCalls: () => queryCalls,
    resetQueryCalls: () => {
      queryCalls = 0;
    },
    seed(seededRows) {
      rows = seededRows.map((r) => ({ ...r }));
    },
    script,
  };
}

const makeScript = (len = 6) =>
  Array.from({ length: len }, (_, i) => ({
    innings: 1,
    over: 0,
    ball: i + 1,
    runs: i % 3,
    extra_type: null,
    wicket: false,
    batter: `Batter ${i}`,
    bowler: `Bowler ${i}`,
  }));

const noopCommentary = {
  lookup: () => 'Great delivery',
  onBallPublishedWithoutCommentary: () => {},
  onCycleComplete: () => {},
};

describe('simulator idle pause', () => {
  it('pauses after IDLE_PAUSE_MS, logs once, and runs zero DB queries while paused', async () => {
    const clock = createFakeClock();
    const script = makeScript(6);
    const db = createFakeDb(script);
    const logs = [];
    const published = [];

    const sim = createSimulator({
      poolImpl: db.poolImpl,
      queryFn: db.queryFn,
      withMatchLockFn: db.withMatchLockFn,
      script,
      scoreOverFn: async () => {},
      commentaryImpl: noopCommentary,
      hubImpl: { publish: (_m, msg) => published.push(msg) },
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      logFn: (m) => logs.push(m),
      errorFn: (m) => {
        throw new Error(String(m));
      },
      getBallIntervalMs: () => 5_000,
      getBigEventIntervalMs: () => 5_000,
      getIdlePauseMs: () => 12_000,
    });

    sim.start();
    // Bowls at t=5s and t=10s (both < 12s idle)
    await clock.advanceBy(10_000);
    assert.equal(published.length, 2);
    assert.equal(sim.isPaused(), false);

    // At t=15s (>= 12s idle), pauses without bowling
    await clock.advanceBy(5_000);
    assert.equal(sim.isPaused(), true);
    assert.equal(published.length, 2);
    assert.deepEqual(logs, ['simulator paused (idle)']);
    assert.equal(clock.pendingCount(), 0);

    // No DB queries while paused
    db.resetQueryCalls();
    await clock.advanceBy(60_000);
    assert.equal(db.getQueryCalls(), 0);
    assert.deepEqual(logs, ['simulator paused (idle)']);
    sim.stop();
  });

  it('resumes immediately on activity and publishes the next ball within BALL_INTERVAL_MS', async () => {
    const clock = createFakeClock();
    const script = makeScript(6);
    const db = createFakeDb(script);
    const published = [];

    const sim = createSimulator({
      poolImpl: db.poolImpl,
      queryFn: db.queryFn,
      withMatchLockFn: db.withMatchLockFn,
      script,
      scoreOverFn: async () => {},
      commentaryImpl: noopCommentary,
      hubImpl: { publish: (_m, msg) => published.push(msg) },
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      logFn: () => {},
      getBallIntervalMs: () => 7_000,
      getBigEventIntervalMs: () => 10_000,
      getIdlePauseMs: () => 10_000,
    });

    sim.start();
    // Bowls at t=7s (since 7s < 10s idle), then pauses at t=14s (since 14s >= 10s idle)
    await clock.advanceBy(14_000);
    assert.equal(sim.isPaused(), true);
    assert.equal(published.length, 1);

    // Activity wakes the simulator immediately
    sim.recordActivity();
    assert.equal(sim.isPaused(), false);
    assert.equal(clock.nextDelay(), 7_000);

    await clock.advanceBy(7_000);
    assert.equal(published.length, 2);
    assert.equal(published[1].seq, 2);
    sim.stop();
  });

  it('continues from stored seq, cycle, and position on resume without gaps or duplicates', async () => {
    const clock = createFakeClock();
    const script = makeScript(6);
    const db = createFakeDb(script);
    const published = [];

    const sim = createSimulator({
      poolImpl: db.poolImpl,
      queryFn: db.queryFn,
      withMatchLockFn: db.withMatchLockFn,
      script,
      scoreOverFn: async () => {},
      commentaryImpl: noopCommentary,
      hubImpl: { publish: (_m, msg) => published.push(msg) },
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      logFn: () => {},
      getBallIntervalMs: () => 5_000,
      getBigEventIntervalMs: () => 5_000,
      getIdlePauseMs: () => 12_000,
    });

    // Seed 2 balls already stored in cycle 1
    db.seed([
      { match_id: 'demo', seq: 10, cycle: 1, innings: 1, over: 0, ball: 1, runs: 0, extra_type: null, wicket: false, batter: 'Batter 0', bowler: 'Bowler 0', commentary: 'c0' },
      { match_id: 'demo', seq: 11, cycle: 1, innings: 1, over: 0, ball: 2, runs: 1, extra_type: null, wicket: false, batter: 'Batter 1', bowler: 'Bowler 1', commentary: 'c1' },
    ]);

    sim.start();
    await clock.advanceBy(5_000);
    assert.equal(published.length, 1);
    assert.equal(published[0].seq, 12);
    assert.equal(published[0].cycle, 1);
    assert.equal(published[0].ball, 3);

    // At t=10s bowls seq 13 (10s < 12s idle); at t=15s pauses (15s >= 12s idle)
    await clock.advanceBy(10_000);
    assert.equal(sim.isPaused(), true);
    assert.equal(published.length, 2);
    assert.equal(published[1].seq, 13);

    // Resume and verify exact continuation (seq 14, cycle 1, ball 5)
    sim.recordActivity();
    await clock.advanceBy(5_000);
    assert.equal(published.length, 3);
    assert.equal(published[2].seq, 14);
    assert.equal(published[2].cycle, 1);
    assert.equal(published[2].ball, 5);
    sim.stop();
  });

  it('disables pausing when IDLE_PAUSE_MS is 0', async () => {
    const clock = createFakeClock();
    const script = makeScript(6);
    const db = createFakeDb(script);
    const logs = [];
    const published = [];

    const sim = createSimulator({
      poolImpl: db.poolImpl,
      queryFn: db.queryFn,
      withMatchLockFn: db.withMatchLockFn,
      script,
      scoreOverFn: async () => {},
      commentaryImpl: noopCommentary,
      hubImpl: { publish: (_m, msg) => published.push(msg) },
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      logFn: (m) => logs.push(m),
      getBallIntervalMs: () => 5_000,
      getBigEventIntervalMs: () => 5_000,
      getIdlePauseMs: () => 0,
    });

    sim.start();
    // Advance well beyond the default 10-minute idle window without any activity
    await clock.advanceBy(700_000);
    assert.equal(sim.isPaused(), false);
    assert.equal(published.length, 140);
    assert.deepEqual(logs, []);
    sim.stop();
  });

  it('does not count /api/health or /api/health/deep as activity, but counts API paths', () => {
    assert.equal(isActivityPath('/api/health'), false);
    assert.equal(isActivityPath('/api/health/deep'), false);
    assert.equal(isActivityPath('/api/health/check'), false);

    assert.equal(isActivityPath('/api/matches'), true);
    assert.equal(isActivityPath('/api/matches/demo/snapshot'), true);
    assert.equal(isActivityPath('/api/matches/demo/balls'), true);
    assert.equal(isActivityPath('/api/matches/demo/commentary'), true);
    assert.equal(isActivityPath('/api/matches/demo/predictions'), true);
    assert.equal(isActivityPath('/api/matches/demo/chat'), true);
    assert.equal(isActivityPath('/api/matches/demo/ask'), true);
    assert.equal(isActivityPath('/api/matches/demo/simulate'), true);
    assert.equal(isActivityPath('/api/auth/login'), true);
    assert.equal(isActivityPath('/api/auth/me'), true);
    assert.equal(isActivityPath('/snapshot'), true);
    assert.equal(isActivityPath('/balls'), true);
    assert.equal(isActivityPath('/commentary'), true);
    assert.equal(isActivityPath('/predictions'), true);
    assert.equal(isActivityPath('/chat'), true);
    assert.equal(isActivityPath('/ask'), true);
  });

  it('skips commentary DB queries while paused', async () => {
    let dbQueries = 0;
    let paused = true;
    const orch = createCommentaryOrchestrator({
      queryFn: async () => {
        dbQueries += 1;
        return { rows: [] };
      },
      hubPub: () => {},
      cacheImpl: {
        load: async () => {},
        get: () => null,
        put: () => {},
      },
      batchGen: {
        isBreakerOpen: () => false,
        run: async () => ({ map: new Map(), skipped: false }),
      },
      getEnabled: () => true,
      getApiKey: () => 'test-key',
      isPaused: () => paused,
    });

    await orch.init({ script: makeScript(3), matchId: 'demo' });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(dbQueries, 0);
    orch.stop();
  });
});
