import jwt from 'jsonwebtoken';

const FALLBACK_DEV_SECRET = 'dev_super_secret_jwt_key_change_in_prod';
const envSecret = process.env.JWT_SECRET;

if (
  process.env.NODE_ENV === 'production' &&
  (!envSecret || envSecret.length < 32 || envSecret.includes('change_'))
) {
  throw new Error(
    'FATAL: JWT_SECRET must be set to a strong random string (at least 32 characters) in production.'
  );
}

const JWT_SECRET = envSecret || FALLBACK_DEV_SECRET;

export function signToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, email: user.email },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

export function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const token = header.slice(7);
  try {
    req.user = verifyToken(token);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}
