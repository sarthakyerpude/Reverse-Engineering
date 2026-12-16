require('dotenv').config();

/**
 * Central security configuration for Infyshopy.
 *
 * Only ONE account is permitted to sign in. Credentials are read from the
 * server environment (never from the frontend) and the password is stored in
 * the database as a bcrypt hash.
 */
const AUTH_USERNAME = String(process.env.AUTH_USERNAME || 'amanmalik').trim().toLowerCase();
const AUTH_PASSWORD = String(process.env.AUTH_PASSWORD || 'amanmalik@123456');

// JWT configuration (HS256). Never expose the secret to the client.
const JWT_SECRET =
  process.env.JWT_SECRET ||
  process.env.SESSION_SECRET ||
  'infyshopy-jwt-secret-change-me-in-production';

const JWT_ISSUER = 'infyshopy';
const JWT_AUDIENCE = 'infyshopy-studio';
const JWT_ALGORITHM = 'HS256';
const JWT_EXPIRES_IN = '7d';
const JWT_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
// Global session epoch. Every issued JWT embeds this value; tokens without
// the current value are rejected. Bumping it invalidates ALL existing logins.
const JWT_TOKEN_VERSION = 2;

// Strict username allowlist: blocks SQL injection and XSS payloads outright.
const USERNAME_PATTERN = /^[a-z0-9_.-]{3,32}$/;
const MAX_PASSWORD_LENGTH = 128;

function normalizeUsername(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isValidUsername(value) {
  return typeof value === 'string' && USERNAME_PATTERN.test(value);
}

function isValidPasswordInput(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_PASSWORD_LENGTH &&
    !value.includes('\0')
  );
}

function isAuthorizedUsername(value) {
  return normalizeUsername(value) === AUTH_USERNAME;
}

module.exports = {
  AUTH_USERNAME,
  AUTH_PASSWORD,
  JWT_SECRET,
  JWT_ISSUER,
  JWT_AUDIENCE,
  JWT_ALGORITHM,
  JWT_EXPIRES_IN,
  JWT_COOKIE_MAX_AGE_MS,
  JWT_TOKEN_VERSION,
  USERNAME_PATTERN,
  MAX_PASSWORD_LENGTH,
  normalizeUsername,
  isValidUsername,
  isValidPasswordInput,
  isAuthorizedUsername
};
