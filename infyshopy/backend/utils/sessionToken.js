const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const {
  JWT_SECRET,
  JWT_ISSUER,
  JWT_AUDIENCE,
  JWT_ALGORITHM,
  JWT_EXPIRES_IN,
  JWT_TOKEN_VERSION
} = require('../config/security');

// In-memory deny-list for tokens revoked via logout (defence in depth on top
// of deleting the server-side session row).
const revokedJtis = new Map();

function cleanupRevoked() {
  const now = Date.now();
  for (const [jti, expMs] of revokedJtis.entries()) {
    if (expMs <= now) revokedJtis.delete(jti);
  }
}

/**
 * Create a standards-compliant JSON Web Token (HS256) for the signed-in user.
 */
function createSignedToken(user, ttlMs) {
  const options = {
    algorithm: JWT_ALGORITHM,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    jwtid: crypto.randomUUID()
  };
  if (typeof ttlMs === 'number') {
    options.expiresIn = Math.max(1, Math.floor(ttlMs / 1000));
  } else {
    options.expiresIn = JWT_EXPIRES_IN;
  }

  return jwt.sign(
    {
      sub: user.id,
      username: user.username,
      role: user.role || 'owner',
      tv: JWT_TOKEN_VERSION
    },
    JWT_SECRET,
    options
  );
}

/**
 * Verify a JWT signature, issuer, audience, algorithm and expiry.
 * Returns the decoded payload or null when the token is invalid/revoked.
 */
function verifySignedToken(token) {
  if (!token || typeof token !== 'string') return null;

  try {
    const payload = jwt.verify(token, JWT_SECRET, {
      algorithms: [JWT_ALGORITHM],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE
    });

    if (!payload || typeof payload !== 'object') return null;

    // Reject any token issued before the current global session epoch.
    if (payload.tv !== JWT_TOKEN_VERSION) return null;

    if (payload.jti) {
      cleanupRevoked();
      const revokedUntil = revokedJtis.get(payload.jti);
      if (revokedUntil && revokedUntil > Date.now()) return null;
    }

    return payload;
  } catch {
    return null;
  }
}

function revokeToken(token) {
  if (!token) return;
  try {
    const payload = jwt.verify(token, JWT_SECRET, {
      algorithms: [JWT_ALGORITHM],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      ignoreExpiration: true
    });
    if (payload && payload.jti) {
      const expMs = payload.exp ? payload.exp * 1000 : Date.now() + 7 * 24 * 60 * 60 * 1000;
      revokedJtis.set(payload.jti, expMs);
    }
  } catch {
    // Invalid token: nothing to revoke.
  }
}

module.exports = {
  createSignedToken,
  verifySignedToken,
  revokeToken
};
