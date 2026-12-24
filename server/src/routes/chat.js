import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth } from '../auth.js';
import { createRateLimiter } from '../rate-limiter.js';
import { moderate, validateChatText } from '../moderation.js';
import hub from '../hub.js';

const router = Router();
const chatLimiter = createRateLimiter({ limit: 5, windowMs: 10_000 });
setInterval(() => chatLimiter.sweep(), 60_000).unref();

async function matchExists(id) {
  const { rows } = await query('SELECT id FROM matches WHERE id = $1', [id]);
  return rows.length > 0;
}

const MAX_ABUSE_WARNINGS = 3;

router.post('/:id/chat', requireAuth, async (req, res) => {
  const matchId = req.params.id;
  try {
    const { rows: userRows } = await query(
      'SELECT blocked, abuse_strikes, role FROM users WHERE id = $1',
      [req.user.id]
    );
    const sender = userRows[0];
    if (!sender) {
      return res.status(401).json({ error: 'User no longer exists' });
    }
    if (sender.blocked) {
      return res.status(403).json({
        code: 'account_blocked',
        error: 'Your account has been blocked for repeated abusive language.',
        blocked: true,
        strikes: sender.abuse_strikes,
        remainingChances: 0,
      });
    }

    if (!(await matchExists(matchId))) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const valid = validateChatText(req.body?.text);
    if (!valid.ok) {
      return res.status(400).json({ code: 'invalid', error: valid.error });
    }

    const rate = chatLimiter.check(String(req.user.id));
    if (!rate.allowed) {
      res.set('Retry-After', String(Math.ceil(rate.retryAfterMs / 1000)));
      return res.status(429).json({
        code: 'rate_limited',
        error: 'Slow down a little.',
        retryAfterMs: rate.retryAfterMs,
      });
    }

    const mod = await moderate(valid.text);
    if (!mod.allowed) {
      const { rows: strikeRows } = await query(
        `UPDATE users
         SET abuse_strikes = abuse_strikes + 1,
             blocked = CASE
               WHEN abuse_strikes + 1 > $2 AND role <> 'admin' THEN true
               ELSE blocked
             END,
             blocked_at = CASE
               WHEN abuse_strikes + 1 > $2 AND role <> 'admin' AND blocked_at IS NULL THEN now()
               ELSE blocked_at
             END
         WHERE id = $1
         RETURNING abuse_strikes, blocked`,
        [req.user.id, MAX_ABUSE_WARNINGS]
      );
      const updated = strikeRows[0] || { abuse_strikes: 1, blocked: false };
      const strikes = updated.abuse_strikes;
      const blocked = Boolean(updated.blocked);
      const remainingChances = Math.max(0, MAX_ABUSE_WARNINGS - strikes);

      console.warn('Chat message blocked:', {
        userId: req.user.id,
        matchId,
        source: mod.source,
        strikes,
        blocked,
      });

      if (blocked) {
        return res.status(403).json({
          code: 'account_blocked',
          error:
            'Your account has been blocked because you used abusive language more than 3 times.',
          strikes,
          remainingChances: 0,
          blocked: true,
        });
      }

      const chanceText =
        strikes < MAX_ABUSE_WARNINGS
          ? `Warning ${strikes} of ${MAX_ABUSE_WARNINGS}. You have ${remainingChances} ${
              remainingChances === 1 ? 'chance' : 'chances'
            } remaining before your account is blocked.`
          : `Final warning (${strikes} of ${MAX_ABUSE_WARNINGS}). One more abusive message will block your account.`;

      return res.status(422).json({
        code: 'moderation_blocked',
        error: `That message was blocked by chat moderation. ${chanceText}`,
        strikes,
        remainingChances,
        blocked: false,
      });
    }

    const { rows } = await query(
      `WITH ins AS (
         INSERT INTO messages (match_id, user_id, text)
         VALUES ($1, $2, $3)
         RETURNING id, match_id, user_id, text, created_at
       )
       SELECT ins.id, ins.match_id, ins.user_id, u.name, ins.text, ins.created_at
       FROM ins
       JOIN users u ON u.id = ins.user_id`,
      [matchId, req.user.id, valid.text]
    );
    const row = rows[0];

    const message = {
      id: Number(row.id),
      matchId: row.match_id,
      userId: row.user_id,
      name: row.name,
      text: row.text,
      createdAt: row.created_at,
    };

    hub.publish(matchId, { type: 'chat', ...message });
    res.status(201).json({ message });

    query(
      `DELETE FROM messages
       WHERE match_id = $1
         AND id < (
           SELECT id FROM messages
           WHERE match_id = $1
           ORDER BY id DESC
           LIMIT 1 OFFSET 499
         )`,
      [matchId]
    ).catch((err) => console.error('Chat retention cleanup error:', err));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to send message' });
  }
});

router.get('/:id/chat', async (req, res) => {
  const rawLimit = req.query.limit ?? '50';
  if (typeof rawLimit !== 'string' || !/^\d+$/.test(rawLimit) || Number(rawLimit) < 1) {
    return res.status(400).json({ error: 'limit must be a positive integer' });
  }
  const limit = Math.min(Number(rawLimit), 100);
  const matchId = req.params.id;

  try {
    if (!(await matchExists(matchId))) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const { rows } = await query(
      `SELECT * FROM (
         SELECT m.id, m.match_id, m.user_id, u.name, m.text, m.created_at
         FROM messages m
         JOIN users u ON u.id = m.user_id
         WHERE m.match_id = $1
         ORDER BY m.id DESC
         LIMIT $2
       ) sub
       ORDER BY id ASC`,
      [matchId, limit]
    );

    res.json({
      messages: rows.map((r) => ({
        id: Number(r.id),
        matchId: r.match_id,
        userId: r.user_id,
        name: r.name,
        text: r.text,
        createdAt: r.created_at,
      })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load chat' });
  }
});

export default router;
