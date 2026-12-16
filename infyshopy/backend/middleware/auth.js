const { findUserByUsername, getUserById } = require('../db/database');
const { verifySignedToken } = require('../utils/sessionToken');
const { isAuthorizedUsername } = require('../config/security');

/**
 * Extracts and verifies the JWT from the HttpOnly cookie or Bearer header.
 * Only the single authorized account is ever allowed through.
 */
function authMiddleware(req, res, next) {
  req.user = null;

  const cookieToken = req.cookies?.infy_auth_session;
  const headerToken = req.headers['authorization']?.replace(/^Bearer\s+/i, '');
  const token = cookieToken || headerToken;

  if (!token) return next();

  const payload = verifySignedToken(token);
  if (!payload) return next();

  // Hard gate: tokens for any other username are rejected.
  if (!isAuthorizedUsername(payload.username)) return next();

  const dbUser =
    getUserById(payload.sub) ||
    findUserByUsername(payload.username);

  if (!dbUser || !isAuthorizedUsername(dbUser.username)) return next();

  req.user = {
    id: dbUser.id,
    username: dbUser.username,
    email: dbUser.email,
    fullName: dbUser.full_name,
    role: dbUser.role,
    balance: dbUser.balance_credits,
    sellerCode: dbUser.seller_code,
    phone: dbUser.phone,
    countryCode: dbUser.country_code
  };
  req.sessionToken = token;
  req.jwtPayload = payload;
  return next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ authenticated: false, error: 'Authentication required' });
  }
  next();
}

module.exports = {
  authMiddleware,
  requireAuth
};
