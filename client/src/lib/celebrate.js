export const MAX_SEEN_KEYS = 100;
export const HIDDEN_GRACE_MS = 120_000;

const HEADLINES = ['Spot on!', 'Called it!', 'What a prediction!'];

export function overKeyOf(p) {
  return `${p.cycle}-${p.innings}-${p.over}`;
}

export function headlineForOver(over = 0) {
  return HEADLINES[Math.abs(over) % HEADLINES.length];
}

export function findNewCorrect(predictions, seenKeys) {
  if (!Array.isArray(predictions) || predictions.length === 0) return [];
  const seen = seenKeys instanceof Set ? seenKeys : new Set(seenKeys || []);

  return predictions
    .filter((p) => p && p.points === 10 && !seen.has(overKeyOf(p)))
    .sort((a, b) => a.cycle - b.cycle || a.innings - b.innings || a.over - b.over);
}

export function isWithinHiddenGrace(detectedAt, now = Date.now()) {
  return now - detectedAt < HIDDEN_GRACE_MS;
}

export function loadSeenKeys(userId, storage) {
  if (!userId) return new Set();
  const store = storage ?? (typeof window !== 'undefined' ? window.sessionStorage : null);
  if (!store) return new Set();

  try {
    const raw = store.getItem(`kb_celebrated_${userId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.slice(-MAX_SEEN_KEYS)) : new Set();
  } catch {
    return new Set();
  }
}

export function saveSeenKeys(userId, seenKeys, storage) {
  if (!userId) return;
  const store = storage ?? (typeof window !== 'undefined' ? window.sessionStorage : null);
  if (!store) return;

  try {
    const arr = Array.from(seenKeys).slice(-MAX_SEEN_KEYS);
    store.setItem(`kb_celebrated_${userId}`, JSON.stringify(arr));
  } catch {
    // ignore storage errors
  }
}

export function mergeCelebrationItems(currentItems, incomingItems) {
  const byKey = new Map();
  for (const item of currentItems || []) byKey.set(overKeyOf(item), item);
  for (const item of incomingItems || []) byKey.set(overKeyOf(item), item);
  return Array.from(byKey.values()).sort(
    (a, b) => a.cycle - b.cycle || a.innings - b.innings || a.over - b.over
  );
}
