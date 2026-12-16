const express = require('express');
const bcrypt = require('bcryptjs');
const {
  findUserByUsername,
  createSession,
  deleteSession
} = require('../db/database');
const { createSignedToken, revokeToken } = require('../utils/sessionToken');
const {
  JWT_COOKIE_MAX_AGE_MS,
  normalizeUsername,
  isValidUsername,
  isValidPasswordInput,
  isAuthorizedUsername
} = require('../config/security');

const router = express.Router();

// ---------------------------------------------------------------------------
// Brute-force protection: 5 failed attempts per IP + username per 15 minutes.
// ---------------------------------------------------------------------------
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 5;
const loginAttempts = new Map();

function attemptKey(req) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return `${ip}|${normalizeUsername(req.body?.username)}`;
}

function pruneAttempts(now) {
  if (loginAttempts.size < 500) return;
  for (const [key, entry] of loginAttempts.entries()) {
    if (entry.resetAt <= now) loginAttempts.delete(key);
  }
}

function loginRateLimit(req, res, next) {
  const now = Date.now();
  pruneAttempts(now);
  const key = attemptKey(req);
  const entry = loginAttempts.get(key);

  if (entry && entry.resetAt > now && entry.count >= MAX_LOGIN_ATTEMPTS) {
    const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({
      error: 'Too many failed login attempts. Please try again later.'
    });
  }

  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 0, resetAt: now + LOGIN_WINDOW_MS });
  }
  return next();
}

function recordLoginFailure(req) {
  const key = attemptKey(req);
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearLoginFailures(req) {
  loginAttempts.delete(attemptKey(req));
}

// Helper to set the JWT as an HttpOnly cookie (not readable by JavaScript).
function setSessionCookie(res, token) {
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  res.cookie('infy_auth_session', token, {
    httpOnly: true,
    secure: isProd,
    sameSite: process.env.VERCEL ? 'none' : 'lax',
    maxAge: JWT_COOKIE_MAX_AGE_MS,
    path: '/'
  });
}

// POST /auth/login
// Only the single configured account (amanmalik) is permitted to sign in.
router.post('/login', loginRateLimit, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  const username = normalizeUsername(req.body?.username);
  const password = req.body?.password;
  const genericError = { error: 'Invalid username or password' };

  // Strict allowlist validation blocks SQL injection / XSS payloads before
  // they ever reach the database layer.
  if (!isValidUsername(username) || !isValidPasswordInput(password)) {
    recordLoginFailure(req);
    return res.status(401).json(genericError);
  }

  if (!isAuthorizedUsername(username)) {
    recordLoginFailure(req);
    return res.status(401).json(genericError);
  }

  const user = findUserByUsername(username);
  const passwordMatches = user ? bcrypt.compareSync(password, user.password_hash) : false;

  if (!user || !passwordMatches || !isAuthorizedUsername(user.username)) {
    recordLoginFailure(req);
    return res.status(401).json(genericError);
  }

  // Issue a signed JWT (HS256) and persist the session for revocation support.
  const token = createSignedToken(user);
  const expiresAt = new Date(Date.now() + JWT_COOKIE_MAX_AGE_MS);
  try {
    createSession(user.id, token, expiresAt);
  } catch (err) {
    console.warn('Session DB persistence warning (JWT remains valid):', err.message);
  }

  setSessionCookie(res, token);
  clearLoginFailures(req);

  return res.json({
    ok: true,
    message: 'Signed in successfully',
    user: {
      username: user.username,
      fullName: user.full_name,
      role: user.role,
      sellerCode: user.seller_code,
      balance: user.balance_credits
    }
  });
});

// POST /auth/register — public registration is permanently disabled.
router.post('/register', (req, res) => {
  return res.status(403).json({ error: 'Registration is disabled. Only the authorized account can sign in.' });
});

// GET /auth/session
router.get('/session', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!req.user) {
    return res.status(401).json({ authenticated: false, error: 'Session expired or not found' });
  }
  return res.json({
    authenticated: true,
    user: {
      username: req.user.username,
      fullName: req.user.fullName,
      role: req.user.role,
      balance: req.user.balance,
      sellerCode: req.user.sellerCode
    }
  });
});

// POST /auth/logout
router.post('/logout', (req, res) => {
  if (req.sessionToken) {
    try {
      deleteSession(req.sessionToken);
    } catch {}
    revokeToken(req.sessionToken);
  }
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  res.clearCookie('infy_auth_session', {
    httpOnly: true,
    secure: isProd,
    sameSite: process.env.VERCEL ? 'none' : 'lax',
    path: '/'
  });
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ ok: true, message: 'Signed out successfully' });
});

module.exports = router;
