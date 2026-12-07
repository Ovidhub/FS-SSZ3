'use strict';

/**
 * Authentication: HMAC-signed session cookies + bcrypt password hashing.
 * No server-side session store needed — the token is self-contained but
 * verified against the user record on every request.
 */

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { q } = require('./db');

// Stable fallback keeps sessions valid across serverless cold starts/instances.
// Set SESSION_SECRET in production (Vercel env var) to override.
const SECRET =
  process.env.SESSION_SECRET ||
  'crownfield-demo-fallback-secret-set-SESSION_SECRET-in-production';

const COOKIE_NAME = 'sas_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

function sign(payloadB64) {
  return crypto.createHmac('sha256', SECRET).update(payloadB64).digest('base64url');
}

function createToken(user) {
  const payload = b64url(
    JSON.stringify({ uid: user.id, role: user.role, exp: Date.now() + SESSION_TTL_MS })
  );
  return `${payload}.${sign(payload)}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payloadB64, sig] = token.split('.');
  const expected = sign(payloadB64);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload.uid || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function hashPassword(plain) {
  return bcrypt.hashSync(plain, 10);
}

function checkPassword(plain, hash) {
  try {
    return bcrypt.compareSync(plain, hash);
  } catch {
    return false;
  }
}

/** Express middleware — populates req.user when a valid session exists. */
function attachUser(req, res, next) {
  const token = req.cookies && req.cookies[COOKIE_NAME];
  const payload = verifyToken(token);
  if (payload) {
    const user = q.userById.get(payload.uid);
    if (user && user.status === 'active') {
      req.user = { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role };
    }
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Not signed in' });
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Not signed in' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission for this action' });
    }
    next();
  };
}

function setSession(res, user) {
  res.cookie(COOKIE_NAME, createToken(user), {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

function clearSession(res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

module.exports = {
  COOKIE_NAME,
  attachUser,
  requireAuth,
  requireRole,
  setSession,
  clearSession,
  hashPassword,
  checkPassword,
};
