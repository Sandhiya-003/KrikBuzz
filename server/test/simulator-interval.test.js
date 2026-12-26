import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSimulator, resolveBallIntervalMs } from '../src/simulator.js';

function createFakeClock(startMs = 0) {
  let time = startMs;
  let nextId = 1;
  const timers = new Map();

  return {
    now: () => time,
    advanceClockOnly: (ms) => {
      time += ms;
    },
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { id, fn, at: time + ms });
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id);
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
      if (target > time) time = target;
    },
  };
}

function createFakeDb() {
  let rows = [];
  const queryFn = async (text, params = []) => {
    if (text.includes('MAX(seq)')) {
      const maxSeq = rows.reduce((m, r) => Math.max(m, r.seq), 0);
      const maxCycle = rows.reduce((m, r) => Math.max(m, r.cycle), 1);
      return { rows: [{ max_seq: maxSeq, max_cycle: maxCycle }] };
    }
    if (text.includes('COUNT(*)')) {
      const [, cycle] = params;
      return { rows: [{ cnt: rows.filter((r) => r.cycle === cycle).length }] };
    }
    throw new Error(`Unexpected query: ${text}`);
  };
  const poolImpl = {
    async connect() {
      return {
        async query(text, params = []) {
          if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') return { rows: [] };
          if (text.includes('pg_advisory_xact_lock')) return { rows: [] };
          if (text.startsWith('INSERT INTO balls')) {
            const [match_id, seq, cycle, innings, over, ball, runs, extra_type, wicket, batter, bowler, commentary] = params;
            const row = { match_id, seq, cycle, innings, over, ball, runs, extra_type, wicket, batter, bowler, commentary };
            rows.push(row);
            return { rows: [row] };
          }
          if (text.startsWith('DELETE FROM balls')) return { rows: [] };
          throw new Error(`Unexpected client query: ${text}`);
        },
        release() {},
      };
    },
  };
  return { poolImpl, queryFn, withMatchLockFn: async () => {} };
}

const bigEventScript = [
  { innings: 1, over: 0, ball: 1, runs: 6, extra_type: null, wicket: false, batter: 'A', bowler: 'B' },
  { innings: 1, over: 0, ball: 2, runs: 0, extra_type: null, wicket: true, batter: 'A', bowler: 'B' },
  { innings: 1, over: 0, ball: 3, runs: 4, extra_type: null, wicket: false, batter: 'A', bowler: 'B' },
  { innings: 1, over: 0, ball: 4, runs: 1, extra_type: null, wicket: false, batter: 'A', bowler: 'B' },
];

describe('simulator interval guard and pacing', () => {
  it('defaults BALL_INTERVAL_MS to 2500 (<= 3000)', () => {
    const d = resolveBallIntervalMs(undefined, { clamp: true });
    assert.equal(d, 2500);
    assert.ok(d <= 3000);
    assert.equal(resolveBallIntervalMs('', { clamp: true }), 2500);
    assert.equal(resolveBallIntervalMs('invalid', { clamp: true }), 2500);
  });

  it('clamps BALL_INTERVAL_MS=7000 to 3000 and warns once at startup', () => {
    const warnings = [];
    const clock = createFakeClock();
    const db = createFakeDb();

    const sim = createSimulator({
      poolImpl: db.poolImpl,
      queryFn: db.queryFn,
      withMatchLockFn: db.withMatchLockFn,
      script: bigEventScript,
      scoreOverFn: async () => {},
      commentaryImpl: { lookup: () => 'ok', onBallPublishedWithoutCommentary: () => {}, onCycleComplete: () => {} },
      hubImpl: { publish: () => {} },
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      warnFn: (m) => warnings.push(m),
      getBallIntervalMs: () => '7000',
      clampBallInterval: true,
      getIdlePauseMs: () => 0,
    });

    sim.start();
    assert.equal(sim.getState().ballIntervalMs, 3000);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /7000/);
    assert.match(warnings[0], /3000/);
    sim.stop();
  });

  it('keeps consecutive balls <= 3000ms apart even when commentary/scoring take 1000ms and on big events', async () => {
    const clock = createFakeClock(0);
    const db = createFakeDb();
    const bowlTimes = [];

    const sim = createSimulator({
      poolImpl: db.poolImpl,
      queryFn: db.queryFn,
      withMatchLockFn: db.withMatchLockFn,
      script: bigEventScript,
      scoreOverFn: async () => {
        clock.advanceClockOnly(500);
      },
      commentaryImpl: {
        lookup: () => 'ok',
        onBallPublishedWithoutCommentary: () => {
          clock.advanceClockOnly(500);
        },
        onCycleComplete: () => {},
      },
      hubImpl: {
        publish: (_m, msg) => {
          bowlTimes.push({ seq: msg.seq, at: clock.now() });
          // Simulate 1000ms of synchronous/inline commentary + scoring work
          clock.advanceClockOnly(1000);
        },
      },
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      getBallIntervalMs: () => '2500',
      clampBallInterval: true,
      getIdlePauseMs: () => 0,
    });

    sim.start();
    await clock.advanceBy(10_500);
    sim.stop();

    assert.equal(bowlTimes.length, 4);
    for (let i = 1; i < bowlTimes.length; i++) {
      const gap = bowlTimes[i].at - bowlTimes[i - 1].at;
      assert.equal(gap, 2500, `expected 2500ms gap between ball ${i} and ${i + 1}, got ${gap}ms`);
      assert.ok(gap <= 3000);
    }
  });

  it('produces exactly one ball per interval after resuming from a 10-minute pause', async () => {
    const clock = createFakeClock(0);
    const db = createFakeDb();
    const bowlTimes = [];

    const sim = createSimulator({
      poolImpl: db.poolImpl,
      queryFn: db.queryFn,
      withMatchLockFn: db.withMatchLockFn,
      script: bigEventScript,
      scoreOverFn: async () => {},
      commentaryImpl: { lookup: () => 'ok', onBallPublishedWithoutCommentary: () => {}, onCycleComplete: () => {} },
      hubImpl: { publish: (_m, msg) => bowlTimes.push({ seq: msg.seq, at: clock.now() }) },
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      logFn: () => {},
      getBallIntervalMs: () => '2500',
      clampBallInterval: true,
      getIdlePauseMs: () => 15_000,
    });

    sim.start();
    // Bowls at 2.5, 5, 7.5, 10, 12.5s; pauses at 15s
    await clock.advanceBy(15_000);
    assert.equal(sim.isPaused(), true);
    const countBeforePause = bowlTimes.length;
    assert.equal(countBeforePause, 5);

    // Stay paused for 10 minutes
    await clock.advanceBy(600_000);
    assert.equal(bowlTimes.length, countBeforePause);

    // Resume and observe 10 seconds -> exactly 4 balls at 2500ms intervals
    sim.recordActivity();
    await clock.advanceBy(10_000);
    sim.stop();

    const afterResume = bowlTimes.slice(countBeforePause);
    assert.equal(afterResume.length, 4);
    for (let i = 1; i < afterResume.length; i++) {
      const gap = afterResume[i].at - afterResume[i - 1].at;
      assert.ok(gap >= 2500 * 0.8, `gap ${gap}ms < 80% of interval`);
      assert.ok(gap <= 3000, `gap ${gap}ms > 3000ms`);
    }
  });

  it('produces no burst after a 5-second stall and keeps normal gaps within [80%, 3000ms]', async () => {
    const clock = createFakeClock(0);
    const db = createFakeDb();
    const bowlTimes = [];
    let stalledOnce = false;

    const sim = createSimulator({
      poolImpl: db.poolImpl,
      queryFn: db.queryFn,
      withMatchLockFn: db.withMatchLockFn,
      script: bigEventScript,
      scoreOverFn: async () => {},
      commentaryImpl: { lookup: () => 'ok', onBallPublishedWithoutCommentary: () => {}, onCycleComplete: () => {} },
      hubImpl: {
        publish: (_m, msg) => {
          bowlTimes.push({ seq: msg.seq, at: clock.now() });
          if (!stalledOnce) {
            stalledOnce = true;
            // Simulate a 5-second DB/network stall right after ball 1
            clock.advanceClockOnly(5_000);
          }
        },
      },
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      getBallIntervalMs: () => '2500',
      clampBallInterval: true,
      getIdlePauseMs: () => 0,
    });

    sim.start();
    // Ball 1 at t=2500 (stalls to t=7500), then should NOT burst at 7500:
    // ball 2 at t=10000, ball 3 at t=12500, ball 4 at t=15000
    await clock.advanceBy(15_000);
    sim.stop();

    assert.equal(bowlTimes.length, 4);
    // Gap after stall should be stall(5000) + interval(2500) = 7500 (never a burst < 2000)
    assert.equal(bowlTimes[1].at - bowlTimes[0].at, 7500);
    for (let i = 1; i < bowlTimes.length; i++) {
      const gap = bowlTimes[i].at - bowlTimes[i - 1].at;
      assert.ok(gap >= 2500 * 0.8, `gap ${gap}ms < 80% of interval`);
      if (i >= 2) {
        assert.ok(gap <= 3000, `gap ${gap}ms > 3000ms`);
      }
    }
  });
});
