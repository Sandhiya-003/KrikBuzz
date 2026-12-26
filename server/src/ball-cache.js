import { query } from './db.js';
import { isLegal } from './scoreboard.js';

export const DEFAULT_CACHE_SIZE = 300;

function toMsg(row) {
  if (!row) return null;
  if (row.type === 'ball' && row.matchId !== undefined) return row;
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

export function createBallCache({ maxSize = DEFAULT_CACHE_SIZE, matchId = 'demo' } = {}) {
  let buffer = [];
  let initialized = false;
  let matchesLoaded = false;
  const knownMatches = new Set();

  function isContiguous() {
    for (let i = 1; i < buffer.length; i++) {
      if (buffer[i].seq !== buffer[i - 1].seq + 1) return false;
    }
    return true;
  }

  function trim() {
    if (buffer.length > maxSize) {
      buffer = buffer.slice(buffer.length - maxSize);
    }
  }

  function loadBalls(rows) {
    const seen = new Set();
    const next = [];
    for (const r of rows || []) {
      const m = toMsg(r);
      if (m && !seen.has(m.seq)) {
        seen.add(m.seq);
        next.push(m);
      }
    }
    next.sort((a, b) => a.seq - b.seq);
    buffer = next;
    trim();
    initialized = true;
  }

  function append(ball) {
    const msg = toMsg(ball);
    if (!msg) return;
    if (msg.matchId && msg.matchId !== matchId) return;

    if (buffer.length > 0) {
      const lastSeq = buffer[buffer.length - 1].seq;
      if (msg.seq <= lastSeq) return;
    }
    buffer.push(msg);
    trim();
    initialized = true;
  }

  function updateCommentary(seq, text) {
    for (let i = buffer.length - 1; i >= 0; i--) {
      if (buffer[i].seq === seq) {
        buffer[i] = { ...buffer[i], commentary: text };
        return true;
      }
      if (buffer[i].seq < seq) break;
    }
    return false;
  }

  function getMaxSeq() {
    return buffer.length === 0 ? 0 : buffer[buffer.length - 1].seq;
  }

  function getOldestSeq() {
    return buffer.length === 0 ? null : buffer[0].seq;
  }

  function coversSince(since) {
    if (!initialized) return false;
    if (buffer.length === 0) return true;
    if (!isContiguous()) return false;
    return since >= buffer[0].seq - 1;
  }

  function getSince(targetMatchId, since) {
    if (targetMatchId !== matchId || !coversSince(since)) {
      return { hit: false };
    }
    const maxSeq = getMaxSeq();
    if (buffer.length === 0 || since >= maxSeq) {
      return { hit: true, maxSeq, balls: [] };
    }
    const balls = buffer.filter((b) => b.seq > since);
    return { hit: true, maxSeq, balls };
  }

  function getCurrentCycleBalls(targetMatchId) {
    if (targetMatchId !== matchId || !initialized) {
      return { hit: false };
    }
    if (buffer.length === 0) {
      return { hit: true, balls: [] };
    }
    if (!isContiguous()) {
      return { hit: false };
    }
    const currentCycle = buffer[buffer.length - 1].cycle;
    let firstIdx = buffer.length - 1;
    while (firstIdx > 0 && buffer[firstIdx - 1].cycle === currentCycle) {
      firstIdx -= 1;
    }
    // Covered if the cycle started at seq 1, or if we have the previous cycle's last ball right before it
    const cycleStartCovered =
      buffer[firstIdx].seq === 1 ||
      (firstIdx > 0 && buffer[firstIdx - 1].cycle < currentCycle);
    if (!cycleStartCovered) {
      return { hit: false };
    }
    return { hit: true, balls: buffer.slice(firstIdx) };
  }

  function setKnownMatches(ids) {
    knownMatches.clear();
    for (const id of ids || []) knownMatches.add(id);
    matchesLoaded = true;
  }

  function addKnownMatch(id) {
    if (id) knownMatches.add(id);
  }

  function hasKnownMatch(id) {
    return knownMatches.has(id);
  }

  function reset() {
    buffer = [];
    initialized = false;
    matchesLoaded = false;
    knownMatches.clear();
  }

  return {
    matchId,
    loadBalls,
    append,
    updateCommentary,
    isContiguous,
    isInitialized: () => initialized,
    isMatchesLoaded: () => matchesLoaded,
    getMaxSeq,
    getOldestSeq,
    getSize: () => buffer.length,
    coversSince,
    getSince,
    getCurrentCycleBalls,
    setKnownMatches,
    addKnownMatch,
    hasKnownMatch,
    reset,
  };
}

export function createSingleFlightReplay({ maxConcurrent = 3 } = {}) {
  const inFlight = new Map(); // key -> Promise
  let active = 0;
  const waiters = [];

  function acquire() {
    if (active < maxConcurrent) {
      active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => waiters.push(resolve));
  }

  function release() {
    active -= 1;
    if (waiters.length > 0 && active < maxConcurrent) {
      active += 1;
      const next = waiters.shift();
      next();
    }
  }

  function run(key, fn) {
    if (inFlight.has(key)) {
      return inFlight.get(key);
    }
    const promise = (async () => {
      await acquire();
      try {
        return await fn();
      } finally {
        release();
      }
    })();

    inFlight.set(key, promise);
    promise.finally(() => {
      if (inFlight.get(key) === promise) {
        inFlight.delete(key);
      }
    });
    return promise;
  }

  return {
    run,
    getActiveCount: () => active,
    getInFlightCount: () => inFlight.size,
  };
}

export const ballCache = createBallCache({ maxSize: DEFAULT_CACHE_SIZE, matchId: 'demo' });
export const replayLimiter = createSingleFlightReplay({ maxConcurrent: 3 });

export async function initBallCache(matchId = 'demo') {
  const { rows: matchRows } = await query('SELECT id FROM matches');
  ballCache.setKnownMatches(matchRows.map((r) => r.id));

  const { rows: ballRows } = await query(
    `SELECT * FROM (
       SELECT * FROM balls
       WHERE match_id = $1
       ORDER BY seq DESC
       LIMIT $2
     ) sub
     ORDER BY seq ASC`,
    [matchId, DEFAULT_CACHE_SIZE]
  );
  ballCache.loadBalls(ballRows);
}
