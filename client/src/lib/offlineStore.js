const KEY_PREFIX = 'kb_snapshot_';
const MAX_BYTES = 200 * 1024;
const THROTTLE_MS = 2000;

const lastWriteByMatch = new Map();
const pendingByMatch = new Map();

function storageKey(matchId) {
  return `${KEY_PREFIX}${matchId}`;
}

function sanitizePayload(data) {
  const balls = Array.isArray(data.balls) ? data.balls : [];
  const lastSeq =
    typeof data.lastSeq === 'number'
      ? data.lastSeq
      : balls.length > 0
      ? balls[balls.length - 1].seq
      : 0;
  return {
    cycle: data.cycle ?? 1,
    lastSeq,
    balls,
    commentaryBySeq: data.commentaryBySeq || {},
    matchMeta: data.matchMeta || null,
    savedAt: typeof data.savedAt === 'number' ? data.savedAt : Date.now(),
  };
}

function writeNow(matchId, payload) {
  try {
    const serialized = JSON.stringify(sanitizePayload(payload));
    if (serialized.length > MAX_BYTES) return false;
    localStorage.setItem(storageKey(matchId), serialized);
    lastWriteByMatch.set(matchId, Date.now());
    return true;
  } catch {
    return false;
  }
}

export function saveSnapshot(matchId, data, { now = Date.now(), force = false } = {}) {
  if (!matchId || !data) return false;
  pendingByMatch.set(matchId, { ...data, savedAt: data.savedAt ?? now });
  const prev = lastWriteByMatch.get(matchId) || 0;
  if (!force && now - prev < THROTTLE_MS) {
    return false;
  }
  pendingByMatch.delete(matchId);
  return writeNow(matchId, { ...data, savedAt: data.savedAt ?? now });
}

export function flushSnapshot(matchId) {
  const pending = pendingByMatch.get(matchId);
  if (!pending) return false;
  pendingByMatch.delete(matchId);
  return writeNow(matchId, pending);
}

export function loadSnapshot(matchId) {
  if (!matchId) return null;
  try {
    const raw = localStorage.getItem(storageKey(matchId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.balls)) {
      return null;
    }
    return {
      cycle: typeof parsed.cycle === 'number' ? parsed.cycle : 1,
      lastSeq: typeof parsed.lastSeq === 'number' ? parsed.lastSeq : 0,
      balls: parsed.balls,
      commentaryBySeq: parsed.commentaryBySeq && typeof parsed.commentaryBySeq === 'object' ? parsed.commentaryBySeq : {},
      matchMeta: parsed.matchMeta || null,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function resetSnapshotThrottle() {
  lastWriteByMatch.clear();
  pendingByMatch.clear();
}
