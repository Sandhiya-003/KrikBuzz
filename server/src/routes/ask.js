import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth } from '../auth.js';
import { createRateLimiter } from '../rate-limiter.js';
import { getCurrentCycleBalls } from './matches.js';
import { createAskHandler } from '../ask-handler.js';

const router = Router();
const askLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
setInterval(() => askLimiter.sweep(), 60_000).unref();

async function loadMatch(id) {
  const { rows } = await query(
    'SELECT id, team_a, team_b, status FROM matches WHERE id = $1',
    [id]
  );
  return rows[0] || null;
}

router.post(
  '/:id/ask',
  requireAuth,
  createAskHandler({
    loadMatch,
    loadBalls: getCurrentCycleBalls,
    rateLimiter: askLimiter,
  })
);

export default router;
