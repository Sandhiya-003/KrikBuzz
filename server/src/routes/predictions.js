import { Router } from 'express';
import { pool, query, withMatchLock } from '../db.js';
import { requireAuth, optionalAuth } from '../auth.js';
import { BUCKETS, isValidBucket, openTarget } from '../predictions-logic.js';
import { INNINGS_PER_MATCH, OVERS_PER_INNINGS } from '../simulator-script.js';

const router = Router();

async function matchExists(id) {
  const { rows } = await query('SELECT id FROM matches WHERE id = $1', [id]);
  return rows.length > 0;
}

router.post('/:id/predictions', requireAuth, async (req, res) => {
  const { innings, over, bucket } = req.body || {};

  if (
    !Number.isInteger(innings) ||
    innings < 1 ||
    innings > INNINGS_PER_MATCH ||
    !Number.isInteger(over) ||
    over < 0 ||
    over >= OVERS_PER_INNINGS ||
    !isValidBucket(bucket)
  ) {
    return res.status(400).json({
      error: 'Invalid prediction: provide valid innings, over, and bucket (0-5, 6-10, 11+).',
      code: 'invalid',
    });
  }

  const matchId = req.params.id;
  if (matchId !== 'demo' || !(await matchExists(matchId))) {
    return res.status(404).json({ error: 'Match not found' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await withMatchLock(client, matchId);

    const { rows: lastRows } = await client.query(
      'SELECT cycle, innings, over FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1',
      [matchId]
    );
    const target = openTarget(lastRows[0] || null);

    if (innings !== target.innings || over !== target.over) {
      await client.query('ROLLBACK');
      const isPast =
        innings < target.innings || (innings === target.innings && over < target.over);
      if (isPast) {
        return res.status(409).json({
          error: 'This over has already started or finished.',
          code: 'locked',
        });
      }
      return res.status(409).json({
        error: 'This over is not open for predictions yet.',
        code: 'not_open',
      });
    }

    const { rows } = await client.query(
      `INSERT INTO predictions (user_id, match_id, cycle, innings, over, bucket)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING cycle, innings, over, bucket, points`,
      [req.user.id, matchId, target.cycle, innings, over, bucket]
    );

    await client.query('COMMIT');
    res.status(201).json({ prediction: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23505') {
      return res.status(409).json({
        error: 'You have already locked in a prediction for this over.',
        code: 'duplicate',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Failed to save prediction' });
  } finally {
    client.release();
  }
});

router.get('/:id/predictions/open', optionalAuth, async (req, res) => {
  const matchId = req.params.id;
  try {
    if (matchId !== 'demo' || !(await matchExists(matchId))) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const { rows: lastRows } = await query(
      'SELECT cycle, innings, over FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1',
      [matchId]
    );
    const open = openTarget(lastRows[0] || null);

    let mine = null;
    if (req.user) {
      const { rows: mineRows } = await query(
        `SELECT bucket FROM predictions
         WHERE user_id = $1 AND match_id = $2 AND cycle = $3 AND innings = $4 AND over = $5`,
        [req.user.id, matchId, open.cycle, open.innings, open.over]
      );
      mine = mineRows[0]?.bucket ?? null;
    }

    res.json({ open: { ...open, buckets: BUCKETS }, mine });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load open prediction' });
  }
});

router.get('/:id/predictions/mine', requireAuth, async (req, res) => {
  const matchId = req.params.id;
  try {
    if (!(await matchExists(matchId))) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const { rows } = await query(
      `SELECT p.cycle, p.innings, p.over, p.bucket, p.points,
              CASE WHEN p.points IS NOT NULL THEN (
                SELECT COALESCE(SUM(b.runs), 0)::int
                FROM balls b
                WHERE b.match_id = p.match_id
                  AND b.cycle = p.cycle
                  AND b.innings = p.innings
                  AND b.over = p.over
              ) ELSE NULL END AS actual_runs
       FROM predictions p
       WHERE p.user_id = $1 AND p.match_id = $2
       ORDER BY p.cycle DESC, p.innings DESC, p.over DESC
       LIMIT 20`,
      [req.user.id, matchId]
    );

    res.json({
      predictions: rows.map((r) => ({
        cycle: r.cycle,
        innings: r.innings,
        over: r.over,
        bucket: r.bucket,
        points: r.points,
        actualRuns: r.actual_runs,
      })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load predictions' });
  }
});

router.get('/:id/leaderboard', optionalAuth, async (req, res) => {
  const matchId = req.params.id;
  try {
    if (!(await matchExists(matchId))) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const { rows } = await query(
      `WITH stats AS (
         SELECT u.id AS user_id,
                u.name,
                SUM(p.points)::int AS points,
                COUNT(*)::int AS predictions,
                COUNT(*) FILTER (WHERE p.points = 10)::int AS correct
         FROM predictions p
         JOIN users u ON u.id = p.user_id
         WHERE p.match_id = $1 AND p.points IS NOT NULL
         GROUP BY u.id, u.name
       ),
       ranked AS (
         SELECT RANK() OVER (ORDER BY points DESC, correct DESC)::int AS rank,
                user_id, name, points, predictions, correct
         FROM stats
         ORDER BY points DESC, correct DESC, name ASC, user_id ASC
       )
       SELECT rank, user_id AS "userId", name, points, predictions, correct
       FROM ranked
       LIMIT 50`,
      [matchId]
    );

    let me = null;
    if (req.user) {
      me = rows.find((r) => r.userId === req.user.id) || null;
      if (!me) {
        const { rows: meRows } = await query(
          `WITH stats AS (
             SELECT u.id AS user_id,
                    u.name,
                    SUM(p.points)::int AS points,
                    COUNT(*)::int AS predictions,
                    COUNT(*) FILTER (WHERE p.points = 10)::int AS correct
             FROM predictions p
             JOIN users u ON u.id = p.user_id
             WHERE p.match_id = $1 AND p.points IS NOT NULL
             GROUP BY u.id, u.name
           ),
           ranked AS (
             SELECT RANK() OVER (ORDER BY points DESC, correct DESC)::int AS rank,
                    user_id, name, points, predictions, correct
             FROM stats
           )
           SELECT rank, user_id AS "userId", name, points, predictions, correct
           FROM ranked
           WHERE user_id = $2`,
          [matchId, req.user.id]
        );
        me = meRows[0] || null;
      }
    }

    res.json({ leaderboard: rows, me });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load leaderboard' });
  }
});

export default router;
