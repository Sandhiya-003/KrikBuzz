import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth } from '../auth.js';
import { createRateLimiter } from '../rate-limiter.js';
import { isPushConfigured, validateSubscriptionInput } from '../push-logic.js';

const router = Router();
const MAX_SUBS_PER_USER = 5;
const subscribeLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
setInterval(() => subscribeLimiter.sweep(), 60_000).unref();

router.get('/public-key', (_req, res) => {
  if (!isPushConfigured()) {
    return res.status(503).json({ code: 'push_disabled', error: 'Push notifications are disabled' });
  }
  return res.json({ key: process.env.VAPID_PUBLIC_KEY });
});

router.post('/subscribe', requireAuth, async (req, res) => {
  if (!isPushConfigured()) {
    return res.status(503).json({ code: 'push_disabled', error: 'Push notifications are disabled' });
  }

  const rate = subscribeLimiter.check(String(req.user.id));
  if (!rate.allowed) {
    res.set('Retry-After', String(Math.ceil(rate.retryAfterMs / 1000)));
    return res.status(429).json({
      code: 'rate_limited',
      error: 'Too many subscription requests.',
      retryAfterMs: rate.retryAfterMs,
    });
  }

  const valid = validateSubscriptionInput(req.body);
  if (!valid.ok) {
    return res.status(400).json({ code: 'invalid', error: valid.error });
  }

  try {
    const { rows: matchRows } = await query('SELECT id FROM matches WHERE id = $1', [valid.matchId]);
    if (matchRows.length === 0) {
      return res.status(404).json({ error: 'Match not found' });
    }

    await query(
      `INSERT INTO push_subscriptions (user_id, match_id, endpoint, p256dh, auth, failures)
       VALUES ($1, $2, $3, $4, $5, 0)
       ON CONFLICT (endpoint) DO UPDATE
         SET user_id = EXCLUDED.user_id,
             match_id = EXCLUDED.match_id,
             p256dh = EXCLUDED.p256dh,
             auth = EXCLUDED.auth,
             failures = 0`,
      [req.user.id, valid.matchId, valid.endpoint, valid.p256dh, valid.auth]
    );

    // Keep at most 5 subscriptions per user (delete oldest beyond limit)
    await query(
      `DELETE FROM push_subscriptions
       WHERE user_id = $1
         AND id NOT IN (
           SELECT id FROM push_subscriptions
           WHERE user_id = $1
           ORDER BY created_at DESC, id DESC
           LIMIT $2
         )`,
      [req.user.id, MAX_SUBS_PER_USER]
    );

    return res.status(201).json({ ok: true });
  } catch (err) {
    console.error('[push] subscribe error:', err.message);
    return res.status(500).json({ error: 'Failed to save subscription' });
  }
});

router.post('/unsubscribe', requireAuth, async (req, res) => {
  const endpoint = req.body?.endpoint;
  if (typeof endpoint !== 'string' || !endpoint) {
    return res.status(204).end();
  }
  try {
    await query(
      'DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2',
      [req.user.id, endpoint]
    );
    return res.status(204).end();
  } catch (err) {
    console.error('[push] unsubscribe error:', err.message);
    return res.status(500).json({ error: 'Failed to unsubscribe' });
  }
});

export default router;
