const BASE64URL_RE = /^[A-Za-z0-9\-_]+={0,2}$/;

export function isPushConfigured(env = process.env) {
  return Boolean(
    env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT
  );
}

export function buildWicketPayload(ball) {
  const overLabel = `${ball.over + 1}.${ball.ball}`;
  const matchId = ball.matchId || ball.match_id || 'demo';
  const seq = Number(ball.seq);
  return {
    title: 'WICKET!',
    body: `${ball.batter} out, bowler ${ball.bowler} · ${overLabel}`,
    tag: `wicket-${matchId}-${seq}`,
    url: '/',
    matchId,
    seq,
  };
}

export function validateSubscriptionInput(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid request body' };
  }
  const { matchId, subscription } = body;
  if (typeof matchId !== 'string' || !matchId.trim() || matchId.length > 64) {
    return { ok: false, error: 'Valid matchId required' };
  }
  if (!subscription || typeof subscription !== 'object') {
    return { ok: false, error: 'Subscription object required' };
  }
  const { endpoint, keys } = subscription;
  if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length >= 500) {
    return { ok: false, error: 'Endpoint must be an https URL under 500 characters' };
  }
  let parsed;
  try {
    parsed = new URL(endpoint);
  } catch {
    return { ok: false, error: 'Endpoint must be a valid URL' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Endpoint must use https' };
  }
  if (!keys || typeof keys !== 'object') {
    return { ok: false, error: 'Subscription keys required' };
  }
  const { p256dh, auth } = keys;
  if (
    typeof p256dh !== 'string' ||
    p256dh.length === 0 ||
    p256dh.length >= 200 ||
    !BASE64URL_RE.test(p256dh)
  ) {
    return { ok: false, error: 'Valid p256dh key required' };
  }
  if (
    typeof auth !== 'string' ||
    auth.length === 0 ||
    auth.length >= 200 ||
    !BASE64URL_RE.test(auth)
  ) {
    return { ok: false, error: 'Valid auth key required' };
  }
  return {
    ok: true,
    matchId: matchId.trim(),
    endpoint,
    p256dh,
    auth,
  };
}

export function chunkArray(items, size = 20) {
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export function createSenderState({
  throttleMs = 20_000,
  breakerPauseMs = 60_000,
  now = Date.now,
} = {}) {
  let lastNotifiedSeq = 0;
  let pausedUntil = 0;
  const lastSentBySubId = new Map();

  return {
    shouldNotifySeq(seq) {
      if (typeof seq !== 'number' || seq <= lastNotifiedSeq) return false;
      lastNotifiedSeq = seq;
      return true;
    },
    isPaused() {
      return now() < pausedUntil;
    },
    pauseBreaker() {
      pausedUntil = now() + breakerPauseMs;
    },
    canSendToSub(subId) {
      if (!lastSentBySubId.has(subId)) return true;
      return now() - lastSentBySubId.get(subId) >= throttleMs;
    },
    markSentToSub(subId) {
      lastSentBySubId.set(subId, now());
    },
    getLastNotifiedSeq() {
      return lastNotifiedSeq;
    },
  };
}
