import jwt from 'jsonwebtoken';

const SECRET = process.env.JWT_SECRET;
if (process.env.NODE_ENV !== 'test') {
  if (!SECRET) {
    throw new Error('JWT_SECRET is not set');
  }
  if (SECRET === 'test-secret' || SECRET.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters and not the default test secret');
  }
}
const secret = () => SECRET || 'test-secret';

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, secret(), { expiresIn: '7d' });
}

export function verifyToken(token) {
  return jwt.verify(token, secret());
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Missing bearer token' });
  }
  try {
    const payload = verifyToken(token);
    req.user = { id: payload.sub, role: payload.role };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function optionalAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme === 'Bearer' && token) {
    try {
      const payload = verifyToken(token);
      req.user = { id: payload.sub, role: payload.role };
    } catch {
      // ignore invalid token for optionalAuth
    }
  }
  next();
}

export const requireRole = (role) => (req, res, next) =>
  req.user?.role === role ? next() : res.status(403).json({ error: 'Forbidden' });