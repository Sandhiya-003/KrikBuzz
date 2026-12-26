import { pool, query, withMatchLock, isRetryableDbError, withTimeout } from './db.js';
import { isLegal } from './scoreboard.js';
import { buildScript } from './simulator-script.js';
import { scoreOver } from './predictions-scoring.js';
import commentary from './commentary.js';
import hub from './hub.js';
import { ballCache } from './ball-cache.js';

const DEFAULT_MATCH_ID = 'demo';
const DEFAULT_BALL_INTERVAL_MS = 2500;
const MAX_BALL_INTERVAL_MS = 3000;
const DEFAULT_IDLE_PAUSE_MS = 600_000;
const defaultScript = buildScript(42);

export function toBallMessage(row) {
  return {
    type: 'ball',
    matchId: row.match_id,
    seq: Number(row.seq),
    cycle: Number(row.cycle),
    innings: row.innings,
    over: row.over,
    ball: row.ball,
    runs: row.runs,
    extra_type: row.extra_type ?? null,
    wicket: row.wicket,
    batter: row.batter,
    bowler: row.bowler,
    commentary: row.commentary ?? null,
    legal: isLegal(row),
  };
}

export function resolveBallIntervalMs(
  raw,
  { clamp = process.env.NODE_ENV !== 'test', warnFn = console.warn, shouldWarn = false } = {}
) {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_BALL_INTERVAL_MS;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_BALL_INTERVAL_MS;
  if (n > MAX_BALL_INTERVAL_MS && clamp) {
    if (shouldWarn) {
      warnFn(
        `BALL_INTERVAL_MS=${n} exceeds ${MAX_BALL_INTERVAL_MS}ms; clamping to ${MAX_BALL_INTERVAL_MS}ms`
      );
    }
    return MAX_BALL_INTERVAL_MS;
  }
  return n;
}

function parseIdlePauseMs(raw) {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_IDLE_PAUSE_MS;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_IDLE_PAUSE_MS;
  return n;
}

export function createSimulator({
  poolImpl = pool,
  queryFn = query,
  withMatchLockFn = withMatchLock,
  script = defaultScript,
  scoreOverFn = scoreOver,
  commentaryImpl = commentary,
  hubImpl = hub,
  ballCacheImpl = ballCache,
  now = () => Date.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  logFn = console.log,
  warnFn = console.warn,
  errorFn = console.error,
  getBallIntervalMs = () => process.env.BALL_INTERVAL_MS,
  clampBallInterval = process.env.NODE_ENV !== 'test',
  getIdlePauseMs = () => parseIdlePauseMs(process.env.IDLE_PAUSE_MS),
  dbTimeoutMs = 6_000,
  retryBackoffMs = 100,
} = {}) {
  let initialized = false;
  let lastSeq = 0;
  let cycle = 1;
  let position = 0;

  let running = false;
  let paused = false;
  let lastActivityAt = now();
  let timer = null;
  let nextTargetAt = null;
  let lastBallAt = null;
  let clampedWarningLogged = false;
  let mutex = Promise.resolve();

  function getEffectiveBallIntervalMs(allowWarn = false) {
    const raw = getBallIntervalMs();
    const shouldWarn = allowWarn && !clampedWarningLogged;
    const resolved = resolveBallIntervalMs(raw, {
      clamp: clampBallInterval,
      warnFn: (msg) => {
        clampedWarningLogged = true;
        warnFn(msg);
      },
      shouldWarn,
    });
    return resolved;
  }

  function withMutex(fn) {
    const next = mutex.then(fn, fn);
    mutex = next.catch(() => {});
    return next;
  }

  function isIdle() {
    const idleMs = getIdlePauseMs();
    if (idleMs === 0) return false;
    return now() - lastActivityAt >= idleMs;
  }

  function pause() {
    if (paused) return;
    paused = true;
    nextTargetAt = null;
    lastBallAt = null;
    if (timer) {
      clearTimer(timer);
      timer = null;
    }
    logFn('simulator paused (idle)');
  }

  async function recoverState(matchId) {
    const { rows: maxRows } = await queryFn(
      `SELECT COALESCE(MAX(seq), 0)::int AS max_seq,
              COALESCE(MAX(cycle), 1)::int AS max_cycle
       FROM balls WHERE match_id = $1`,
      [matchId]
    );
    lastSeq = maxRows[0].max_seq;
    cycle = maxRows[0].max_cycle;

    const { rows: countRows } = await queryFn(
      `SELECT COUNT(*)::int AS cnt FROM balls WHERE match_id = $1 AND cycle = $2`,
      [matchId, cycle]
    );
    position = countRows[0].cnt;

    if (position >= script.length) {
      cycle += 1;
      position = 0;
    }
    initialized = true;
  }

  async function insertBallTx(matchId, nextSeq, deliveryPosition, delivery, cachedCommentary) {
    const client = await poolImpl.connect();
    let releaseErr = null;
    try {
      await client.query('BEGIN');
      await withMatchLockFn(client, matchId);

      const { rows } = await client.query(
        `INSERT INTO balls
           (match_id, seq, cycle, innings, over, ball, runs, extra_type, wicket, batter, bowler, commentary)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING *`,
        [
          matchId,
          nextSeq,
          cycle,
          delivery.innings,
          delivery.over,
          delivery.ball,
          delivery.runs,
          delivery.extra_type,
          delivery.wicket,
          delivery.batter,
          delivery.bowler,
          cachedCommentary,
        ]
      );
      const insertedRow = rows[0];

      if (deliveryPosition + 1 >= script.length) {
        await client.query('DELETE FROM balls WHERE match_id = $1 AND cycle < $2', [
          matchId,
          cycle - 50,
        ]);
      }

      await client.query('COMMIT');
      return insertedRow;
    } catch (err) {
      releaseErr = err;
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release(isRetryableDbError(releaseErr) ? releaseErr : undefined);
    }
  }

  function bowlNext(matchId = DEFAULT_MATCH_ID) {
    return withMutex(async () => {
      let deliveryPosition;
      let delivery;
      let nextSeq;
      let cachedCommentary;
      let insertedRow;

      const doDbWork = async () => {
        if (!initialized) {
          await recoverState(matchId);
        }

        deliveryPosition = position;
        delivery = script[deliveryPosition];
        nextSeq = lastSeq + 1;
        cachedCommentary = commentaryImpl.lookup(deliveryPosition, delivery);

        for (let attempt = 0; attempt <= 1; attempt++) {
          try {
            return await insertBallTx(
              matchId,
              nextSeq,
              deliveryPosition,
              delivery,
              cachedCommentary
            );
          } catch (err) {
            // If a retry hits UNIQUE(match_id, seq), the first insert committed before socket drop
            if (attempt > 0 && err?.code === '23505') {
              const { rows } = await queryFn(
                'SELECT * FROM balls WHERE match_id = $1 AND seq = $2',
                [matchId, nextSeq]
              );
              if (rows[0]) return rows[0];
            }
            if (attempt === 0 && isRetryableDbError(err)) {
              if (retryBackoffMs > 0) {
                await new Promise((r) => setTimeout(r, retryBackoffMs));
              }
              continue;
            }
            throw err;
          }
        }
      };

      insertedRow = await withTimeout(doDbWork(), dbTimeoutMs, 'simulator DB work');

      // Advance in-memory state only after COMMIT succeeds
      lastSeq = nextSeq;
      position += 1;

      let completedCycle = null;
      if (position >= script.length) {
        completedCycle = cycle;
        cycle += 1;
        position = 0;
      }

      const msg = toBallMessage(insertedRow);
      // Append to recent-ball cache after COMMIT and before publishing to the hub
      ballCacheImpl?.append?.(msg);
      hubImpl.publish(matchId, msg);

      if (cachedCommentary === null) {
        commentaryImpl.onBallPublishedWithoutCommentary({
          seq: msg.seq,
          position: deliveryPosition,
          delivery,
        });
      }

      if (completedCycle !== null) {
        commentaryImpl.onCycleComplete(completedCycle);
      }

      if (msg.ball === 6 && isLegal(msg)) {
        scoreOverFn(matchId, msg.cycle, msg.innings, msg.over).catch((err) => {
          errorFn('Background over scoring failed:', err);
        });
      }

      return msg;
    });
  }

  function scheduleNext() {
    if (!running || paused) return;
    if (isIdle()) {
      pause();
      return;
    }

    const interval = getEffectiveBallIntervalMs(false);
    const minGap = Math.floor(interval * 0.8);
    const currentNow = now();

    // Never catch up missed ticks: reset target if uninitialized or stale in the past
    if (nextTargetAt === null || currentNow - nextTargetAt > interval) {
      nextTargetAt = currentNow + interval;
    }

    let delay = nextTargetAt - currentNow;
    if (delay < 0) {
      nextTargetAt = currentNow + interval;
      delay = interval;
    }

    if (lastBallAt !== null && currentNow + delay < lastBallAt + minGap) {
      nextTargetAt = lastBallAt + minGap;
      delay = Math.max(0, nextTargetAt - currentNow);
    }

    timer = setTimer(async () => {
      timer = null;
      if (!running || paused) return;
      if (isIdle()) {
        pause();
        return;
      }

      const tickStart = now();
      // Guard against late wake-ups or stale targets causing a burst
      if (nextTargetAt === null || tickStart - nextTargetAt > interval) {
        nextTargetAt = tickStart + interval;
      } else {
        nextTargetAt += interval;
      }
      if (nextTargetAt < tickStart + minGap) {
        nextTargetAt = tickStart + minGap;
      }
      lastBallAt = tickStart;

      try {
        await bowlNext(DEFAULT_MATCH_ID);
      } catch (err) {
        errorFn('Simulator tick error:', err);
      } finally {
        scheduleNext();
      }
    }, delay);
  }

  function recordActivity() {
    lastActivityAt = now();
    if (running && paused) {
      paused = false;
      initialized = false;
      nextTargetAt = null;
      lastBallAt = null;
      scheduleNext();
    }
  }

  function start() {
    if (running) return;
    running = true;
    paused = false;
    lastActivityAt = now();
    nextTargetAt = null;
    lastBallAt = null;
    getEffectiveBallIntervalMs(true);
    scheduleNext();
  }

  function stop() {
    running = false;
    paused = false;
    nextTargetAt = null;
    lastBallAt = null;
    if (timer) {
      clearTimer(timer);
      timer = null;
    }
  }

  function isPaused() {
    return paused;
  }

  function getLastActivityAt() {
    return lastActivityAt;
  }

  function getState() {
    return {
      running,
      paused,
      initialized,
      lastSeq,
      cycle,
      position,
      scriptLength: script.length,
      lastActivityAt,
      ballIntervalMs: getEffectiveBallIntervalMs(false),
    };
  }

  return {
    bowlNext,
    start,
    stop,
    recordActivity,
    isPaused,
    getLastActivityAt,
    getState,
  };
}

const defaultSimulator = createSimulator();

export const bowlNext = (matchId) => defaultSimulator.bowlNext(matchId);
export const start = () => defaultSimulator.start();
export const stop = () => defaultSimulator.stop();
export const recordActivity = () => defaultSimulator.recordActivity();
export const isPaused = () => defaultSimulator.isPaused();
export const getLastActivityAt = () => defaultSimulator.getLastActivityAt();
export const getState = () => defaultSimulator.getState();
