import { Router } from 'express';
import { requireAuth, requireRole } from '../auth.js';

const router = Router();

// Admin-only. Real simulator control comes in Step 3.
router.post('/:id/simulate', requireAuth, requireRole('admin'), (req, res) => {
  res.json({ ok: true, matchId: req.params.id, note: 'simulator not wired yet' });
});

export default router;