import { pool, query, withMatchLock } from './db.js';
import { isLegal } from './scoreboard.js';
import { buildScript } from './simulator-script.js';
import { scoreOver } from './predictions-scoring.js';
import commentary from './commentary.js';
import hub from './hub.js';

const DEFAULT_MATCH_ID = 'demo';
const script = buildScript(42);

let initialized = false;
let lastSeq = 0;
let cycle = 1;
let position = 0;

let running = false;
let timer = null;
let mutex = Promise.resolve();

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

function withMutex(fn) {
  const next = mutex.then(fn, fn);
  mutex = next.catch(() => {});
  return next;
}

async function recoverState(matchId) {
  const { rows: maxRows } = await query(
    `SELECT COALESCE(MAX(seq), 0)::int AS max_seq,
            COALESCE(MAX(cycle), 1)::int AS max_cycle
     FROM balls WHERE match_id = $1`,
    [matchId]
  );
  lastSeq = maxRows[0].max_seq;
  cycle = maxRows[0].max_cycle;

  const { rows: countRows } = await query(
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

export function bowlNext(matchId = DEFAULT_MATCH_ID) {
  return withMutex(async () => {
    if (!initialized) {
      await recoverState(matchId);
    }

    const deliveryPosition = position;
    const delivery = script[deliveryPosition];
    const nextSeq = lastSeq + 1;
    const cachedCommentary = commentary.lookup(deliveryPosition, delivery);
    let insertedRow;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await withMatchLock(client, matchId);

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
    hub.publish(matchId, msg);

    if (cachedCommentary === null) {
      commentary.onBallPublishedWithoutCommentary({
        seq: msg.seq,
        position: deliveryPosition,
        delivery,
      });
    }

    if (completedCycle !== null) {
      commentary.onCycleComplete(completedCycle);
    }

    if (msg.ball === 6 && isLegal(msg)) {
      scoreOver(matchId, msg.cycle, msg.innings, msg.over).catch((err) => {
        console.error('Background over scoring failed:', err);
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
  if (!running) return;
  const baseInterval = Number(process.env.BALL_INTERVAL_MS) || 7000;
  const interval = isBigEvent(lastBall)
    ? Math.max(baseInterval, Number(process.env.BIG_EVENT_INTERVAL_MS) || 10_000)
    : baseInterval;

  timer = setTimeout(async () => {
    let bowled = null;
    try {
      bowled = await bowlNext(DEFAULT_MATCH_ID);
    } catch (err) {
      console.error('Simulator tick error:', err);
    } finally {
      scheduleNext(bowled);
    }
  }, interval);
}

export function start() {
  if (running) return;
  running = true;
  scheduleNext();
}

export function stop() {
  running = false;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

export function getState() {
  return {
    running,
    initialized,
    lastSeq,
    cycle,
    position,
    scriptLength: script.length,
  };
}
