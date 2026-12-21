export function createRateLimiter({ limit, windowMs, now = Date.now }) {
  const buckets = new Map();

  function prune(arr, t) {
    const cutoff = t - windowMs;
    return arr.filter((ts) => ts > cutoff);
  }

  function check(key) {
    const t = now();
    const recent = prune(buckets.get(key) || [], t);

    if (recent.length >= limit) {
      buckets.set(key, recent);
      const retryAfterMs = Math.max(1, recent[0] + windowMs - t);
      return { allowed: false, retryAfterMs, remaining: 0 };
    }

    recent.push(t);
    buckets.set(key, recent);
    return { allowed: true, retryAfterMs: 0, remaining: limit - recent.length };
  }

  function sweep() {
    const t = now();
    for (const [key, arr] of buckets.entries()) {
      const recent = prune(arr, t);
      if (recent.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, recent);
      }
    }
  }

  return {
    check,
    sweep,
    get size() {
      return buckets.size;
    },
  };
}
