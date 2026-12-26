import { pool, query, withMatchLock } from './db.js';
import { isLegal } from './scoreboard.js';
import { buildScript } from './simulator-script.js';
import { scoreOver } from './predictions-scoring.js';
import commentary from './commentary.js';
import hub from './hub.js';

const DEFAULT_MATCH_ID = 'demo';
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
  now = () => Date.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  logFn = console.log,
  errorFn = console.error,
  getBallIntervalMs = () => Number(process.env.BALL_INTERVAL_MS) || 7000,
  getBigEventIntervalMs = () => Number(process.env.BIG_EVENT_INTERVAL_MS) || 10_000,
  getIdlePauseMs = () => parseIdlePauseMs(process.env.IDLE_PAUSE_MS),
} = {}) {
  let initialized = false;
  let lastSeq = 0;
  let cycle = 1;
  let position = 0;

  let running = false;
  let paused = false;
  let lastActivityAt = now();
  let timer = null;
  let mutex = Promise.resolve();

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

  function bowlNext(matchId = DEFAULT_MATCH_ID) {
    return withMutex(async () => {
      if (!initialized) {
        await recoverState(matchId);
      }

      const deliveryPosition = position;
      const delivery = script[deliveryPosition];
      const nextSeq = lastSeq + 1;
      const cachedCommentary = commentaryImpl.lookup(deliveryPosition, delivery);
      let insertedRow;

      const client = await poolImpl.connect();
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
        insertedRow = rows[0];

        if (deliveryPosition + 1 >= script.length) {
          await client.query('DELETE FROM balls WHERE match_id = $1 AND cycle < $2', [
            matchId,
            cycle - 50,
          ]);
        }

        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }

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

  function isBigEvent(msg) {
    if (!msg) return false;
    return Boolean(msg.wicket) || ((msg.runs === 4 || msg.runs === 6) && !msg.extra_type);
  }

  function scheduleNext(lastBall = null) {
    if (!running || paused) return;
    if (isIdle()) {
      pause();
      return;
    }

    const baseInterval = getBallIntervalMs();
    const interval = isBigEvent(lastBall)
      ? Math.max(baseInterval, getBigEventIntervalMs())
      : baseInterval;

    timer = setTimer(async () => {
      timer = null;
      if (!running || paused) return;
      if (isIdle()) {
        pause();
        return;
      }

      let bowled = null;
      try {
        bowled = await bowlNext(DEFAULT_MATCH_ID);
      } catch (err) {
        errorFn('Simulator tick error:', err);
      } finally {
        scheduleNext(bowled);
      }
    }, interval);
  }

  function recordActivity() {
    lastActivityAt = now();
    if (running && paused) {
      paused = false;
      initialized = false;
      scheduleNext();
    }
  }

  function start() {
    if (running) return;
    running = true;
    paused = false;
    lastActivityAt = now();
    scheduleNext();
  }

  function stop() {
    running = false;
    paused = false;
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
