import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { computeScoreboard, buildSnapshot } from '../scoreboard.js';
import { bowlNext, toBallMessage } from '../simulator.js';
import { ballCache, replayLimiter } from '../ball-cache.js';

const router = Router();

async function matchExists(id) {
  if (ballCache.hasKnownMatch(id)) return true;
  const { rows } = await query('SELECT id FROM matches WHERE id = $1', [id]);
  if (rows.length > 0) {
    ballCache.addKnownMatch(id);
    return true;
  }
  return false;
}

export async function getCurrentCycleBalls(matchId) {
  const cached = ballCache.getCurrentCycleBalls(matchId);
  if (cached.hit) return cached.balls;
  return replayLimiter.run(`cycle:${matchId}`, async () => {
    const { rows } = await query(
      `SELECT * FROM balls
       WHERE match_id = $1
         AND cycle = (SELECT MAX(cycle) FROM balls WHERE match_id = $1)
       ORDER BY seq ASC`,
      [matchId]
    );
    return rows.map(toBallMessage);
  });
}

router.get('/', async (_req, res) => {
  try {
    const { rows: matchRows } = await query(
      'SELECT id, team_a, team_b, status FROM matches ORDER BY created_at ASC'
    );

    const matches = await Promise.all(
      matchRows.map(async (m) => {
        const balls = await getCurrentCycleBalls(m.id);
        return {
          id: m.id,
          teamA: m.team_a,
          teamB: m.team_b,
          status: m.status,
          scoreboard: balls.length === 0 ? null : computeScoreboard(balls),
        };
      })
    );

    res.json({ matches });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load matches' });
  }
});

router.get('/:id/balls', async (req, res) => {
  const rawSince = req.query.since ?? '0';
  if (typeof rawSince !== 'string' || !/^\d+$/.test(rawSince)) {
    return res.status(400).json({ error: 'since must be a non-negative integer' });
  }
  const since = Number(rawSince);

  try {
    if (!(await matchExists(req.params.id))) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const cached = ballCache.getSince(req.params.id, since);
    if (cached.hit) {
      return res.json({ balls: cached.balls });
    }
    const balls = await replayLimiter.run(`${req.params.id}:${since}`, async () => {
      const { rows } = await query(
        'SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC',
        [req.params.id, since]
      );
      return rows.map(toBallMessage);
    });
    res.json({ balls });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load balls' });
  }
});

router.get('/:id/commentary', async (req, res) => {
  const rawSince = req.query.since ?? '0';
  if (typeof rawSince !== 'string' || !/^\d+$/.test(rawSince)) {
    return res.status(400).json({ error: 'since must be a non-negative integer' });
  }
  const since = Number(rawSince);

  try {
    if (!(await matchExists(req.params.id))) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const { rows } = await query(
      `SELECT seq, commentary AS text
       FROM balls
       WHERE match_id = $1 AND seq > $2 AND commentary IS NOT NULL
       ORDER BY seq ASC
       LIMIT 200`,
      [req.params.id, since]
    );
    res.json({
      commentary: rows.map((r) => ({ seq: Number(r.seq), text: r.text })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load commentary' });
  }
});

router.get('/:id/snapshot', async (req, res) => {
  try {
    if (!(await matchExists(req.params.id))) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const balls = await getCurrentCycleBalls(req.params.id);
    res.json(buildSnapshot(req.params.id, balls));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load snapshot' });
  }
});

router.get('/:id/scoreboard', async (req, res) => {
  try {
    if (!(await matchExists(req.params.id))) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const balls = await getCurrentCycleBalls(req.params.id);
    res.json(computeScoreboard(balls));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load scoreboard' });
  }
});

router.post('/:id/simulate', requireAuth, requireRole('admin'), async (req, res) => {
  if (req.params.id !== 'demo') {
    return res.status(404).json({ error: 'Match not found' });
  }
  try {
    const ball = await bowlNext(req.params.id);
    res.json({ ok: true, ball });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Simulation failed' });
  }
});

export default router;
