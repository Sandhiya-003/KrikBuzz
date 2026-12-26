import { query } from './db.js';
import hub from './hub.js';
import cache from './commentary-cache.js';
import { ballFacts, resolveLine, templateLine } from './commentary-logic.js';
import { createBatchGenerator } from './commentary-gemini.js';

export function createCommentaryOrchestrator({
  queryFn = query,
  hubPub = hub.publish,
  cacheImpl = cache,
  batchGen = createBatchGenerator(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  warmUpPauseMs = 1500,
  safetyTimeoutMs = 15_000,
  getEnabled = () => process.env.COMMENTARY_ENABLED !== 'false',
  getApiKey = () => process.env.GEMINI_API_KEY,
  getModel = () => process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  isPaused: initialIsPaused = () => false,
} = {}) {
  let script = [];
  let matchId = 'demo';
  let stopped = false;
  let isPaused = initialIsPaused;

  const templateFallback = new Map(); // position -> template text
  const pendingBySeq = new Map(); // seq -> { seq, position, delivery, timer }
  let batchRunning = false;

  const stats = {
    geminiCalls: 0,
    geminiFailures: 0,
    cacheHits: 0,
    templateLines: 0,
    lateLines: 0,
  };

  async function resolvePendingSeq(seq, text) {
    if (isPaused()) return;
    const entry = pendingBySeq.get(seq);
    if (!entry) return;
    pendingBySeq.delete(seq);
    clearTimer(entry.timer);
    stats.lateLines += 1;

    try {
      await queryFn(
        `UPDATE balls SET commentary = $3
         WHERE match_id = $1 AND seq = $2 AND commentary IS NULL`,
        [matchId, seq, text]
      );
      hubPub(matchId, { type: 'commentary', matchId, seq, text });
    } catch (err) {
      console.error('Failed to publish late commentary:', err);
    }
  }

  function resolvePendingForPosition(position, text) {
    for (const [seq, entry] of [...pendingBySeq.entries()]) {
      if (entry.position === position) {
        resolvePendingSeq(seq, text);
      }
    }
  }

  async function backfillCurrentCycle() {
    if (isPaused()) return;
    try {
      const { rows } = await queryFn(
        `SELECT seq FROM balls
         WHERE match_id = $1
           AND cycle = (SELECT MAX(cycle) FROM balls WHERE match_id = $1)
         ORDER BY seq ASC`,
        [matchId]
      );

      for (let pos = 0; pos < rows.length && pos < script.length; pos++) {
        const line = cacheImpl.get(pos, script[pos]);
        if (line) {
          await queryFn(
            `UPDATE balls SET commentary = $3
             WHERE match_id = $1 AND seq = $2 AND commentary IS NULL`,
            [matchId, rows[pos].seq, line]
          );
        }
      }
    } catch (err) {
      console.error('Commentary backfill failed:', err);
    }
  }

  async function runBatchForPositions(positions) {
    if (positions.length === 0 || batchRunning || stopped || isPaused()) return;
    batchRunning = true;
    try {
      const items = positions.map((pos) => ({
        id: pos,
        facts: ballFacts(script[pos]),
      }));

      const apiKey = getApiKey();
      const enabled = getEnabled();

      let map = new Map();
      if (enabled && apiKey && !batchGen.isBreakerOpen()) {
        stats.geminiCalls += 1;
        const res = await batchGen.run(items, {
          apiKey,
          model: getModel(),
        });
        map = res.map;
        if (res.skipped || map.size === 0) {
          stats.geminiFailures += 1;
        }
      }

      for (const pos of positions) {
        const delivery = script[pos];
        const raw = map.get(pos);
        const { text, source } = resolveLine(raw, delivery, pos);
        if (source === 'gemini') {
          cacheImpl.put(pos, delivery, text);
        } else {
          templateFallback.set(pos, text);
          stats.templateLines += 1;
        }
        resolvePendingForPosition(pos, text);
      }
    } catch (err) {
      console.error('Commentary batch error:', err);
    } finally {
      batchRunning = false;
    }

    await backfillCurrentCycle();
  }

  async function warmUp() {
    const missing = [];
    for (let pos = 0; pos < script.length; pos++) {
      if (cacheImpl.get(pos, script[pos]) === null) {
        missing.push(pos);
      }
    }

    if (!getEnabled() || !getApiKey()) {
      for (const pos of missing) {
        const line = templateLine(script[pos], pos);
        templateFallback.set(pos, line);
        stats.templateLines += 1;
        resolvePendingForPosition(pos, line);
      }
      return;
    }

    for (let i = 0; i < missing.length; i += 20) {
      if (stopped || isPaused()) return;
      const chunk = missing.slice(i, i + 20);
      await runBatchForPositions(chunk);
      if (i + 20 < missing.length && !stopped && !isPaused()) {
        await new Promise((r) => setTimer(r, warmUpPauseMs));
      }
    }
  }

  async function init({ script: s, matchId: m = 'demo' }) {
    script = s || [];
    matchId = m;
    stopped = false;
    await cacheImpl.load();
    warmUp().catch((err) => console.error('Commentary warm-up error:', err));
  }

  function lookup(position, delivery) {
    try {
      const cached = cacheImpl.get(position, delivery);
      if (cached !== null) {
        stats.cacheHits += 1;
        return cached;
      }
      return null;
    } catch (err) {
      console.error('Commentary lookup error:', err);
      return null;
    }
  }

  function onBallPublishedWithoutCommentary({ seq, position, delivery }) {
    try {
      if (pendingBySeq.has(seq)) return;

      const timer = setTimer(() => {
        const fallback = templateFallback.get(position) || templateLine(delivery, position);
        resolvePendingSeq(seq, fallback);
      }, safetyTimeoutMs);
      timer.unref?.();

      pendingBySeq.set(seq, { seq, position, delivery, timer });

      if (!getEnabled() || !getApiKey()) {
        const fallback = templateFallback.get(position) || templateLine(delivery, position);
        if (!templateFallback.has(position)) {
          templateFallback.set(position, fallback);
          stats.templateLines += 1;
        }
        resolvePendingSeq(seq, fallback);
        return;
      }

      if (!batchRunning && !batchGen.isBreakerOpen() && script.length > 0) {
        const batchPositions = [];
        for (let p = position; p < script.length && batchPositions.length < 20; p++) {
          if (cacheImpl.get(p, script[p]) === null) {
            batchPositions.push(p);
          }
        }
        if (batchPositions.length > 0) {
          runBatchForPositions(batchPositions).catch((err) =>
            console.error('Commentary prefetch error:', err)
          );
        }
      }
    } catch (err) {
      console.error('onBallPublishedWithoutCommentary error:', err);
    }
  }

  function onCycleComplete(cycle) {
    console.log(`[commentary] cycle ${cycle} summary:`, { ...stats });
  }

  function getStats() {
    return { ...stats };
  }

  function setPausedCheck(fn) {
    isPaused = typeof fn === 'function' ? fn : () => false;
  }

  function stop() {
    stopped = true;
    for (const entry of pendingBySeq.values()) {
      clearTimer(entry.timer);
    }
    pendingBySeq.clear();
  }

  return {
    init,
    lookup,
    onBallPublishedWithoutCommentary,
    onCycleComplete,
    getStats,
    setPausedCheck,
    stop,
  };
}

const commentary = createCommentaryOrchestrator();
export default commentary;
