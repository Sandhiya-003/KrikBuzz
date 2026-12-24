import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query } from '../db.js';
import { signToken, requireAuth } from '../auth.js';
import { createRateLimiter } from '../rate-limiter.js';

const router = Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const authLimiter = createRateLimiter({
  limit: Number(process.env.AUTH_RATE_LIMIT) || 10,
  windowMs: 60_000,
});
setInterval(() => authLimiter.sweep(), 60_000).unref();

function limitAuthByIp(req, res, next) {
  const rate = authLimiter.check(req.ip || 'unknown');
  if (!rate.allowed) {
    res.set('Retry-After', String(Math.ceil(rate.retryAfterMs / 1000)));
    return res.status(429).json({
      code: 'rate_limited',
      error: 'Too many authentication attempts. Please try again shortly.',
      retryAfterMs: rate.retryAfterMs,
    });
  }
  next();
}

const publicUser = (u) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  abuseStrikes: u.abuse_strikes ?? 0,
  blocked: Boolean(u.blocked),
});

router.post('/signup', limitAuthByIp, async (req, res) => {
  const { email, password, name } = req.body || {};
  if (typeof email !== 'string' || !EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'Valid email required' });
  }
  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }
  if (typeof name !== 'string' || !name.trim() || name.length > 50) {
    return res.status(400).json({ error: 'Name required (max 50 characters)' });
  }

  try {
    const hash = await bcrypt.hash(password, 10);
    // role is never taken from the request body: signup always creates a fan
    const { rows } = await query(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'fan') RETURNING id, email, name, role`,
      [email.toLowerCase().trim(), hash, name.trim()]
    );
    res.status(201).json({ token: signToken(rows[0]), user: publicUser(rows[0]) });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Email already registered' });
    console.error(err);
    res.status(500).json({ error: 'Signup failed' });
  }
});

router.post('/login', limitAuthByIp, async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Email and password required' });
  }
  try {
    const { rows } = await query('SELECT * FROM users WHERE email = $1', [email.toLowerCase().trim()]);
    const user = rows[0];
    const ok = user && (await bcrypt.compare(password, user.password_hash));
    if (!ok) return res.status(401).json({ error: 'Invalid email or password' });
    if (user.blocked) {
      return res.status(403).json({
        code: 'account_blocked',
        error: 'Your account has been blocked for repeated abusive language.',
        blocked: true,
        strikes: user.abuse_strikes ?? 4,
        remainingChances: 0,
      });
    }
    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Login failed' });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  const { rows } = await query(
    'SELECT id, email, name, role, abuse_strikes, blocked FROM users WHERE id = $1',
    [req.user.id]
  );
  if (!rows[0]) return res.status(401).json({ error: 'User no longer exists' });
  res.json({ user: publicUser(rows[0]) });
});

export default router;