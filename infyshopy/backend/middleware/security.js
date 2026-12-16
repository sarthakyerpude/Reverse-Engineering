/**
 * Security middleware for Infyshopy backend:
 *  - Hardened HTTP response headers (XSS, clickjacking, MIME sniffing, CSP)
 *  - Recursive input sanitisation for request bodies (strips script/HTML
 *    payloads before they can reach business logic or storage)
 */

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const DANGEROUS_BLOCK_RE = /<\s*(script|style|iframe|object|embed|svg|math|template|noscript)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;
const HTML_TAG_RE = /<[^>]*>/g;
const DANGEROUS_SCHEMES_RE = /(?:javascript|vbscript|data)\s*:/gi;
const EVENT_HANDLER_RE = /\bon[a-z]+\s*=/gi;
const MAX_STRING_LENGTH = 5000;
const PASSWORD_FIELD_RE = /pass(word|code)?$/i;

function sanitizeString(value, maxLength = MAX_STRING_LENGTH) {
  return String(value)
    .replace(CONTROL_CHARS_RE, '')
    .replace(DANGEROUS_BLOCK_RE, '')
    .replace(HTML_TAG_RE, '')
    .replace(DANGEROUS_SCHEMES_RE, '')
    .replace(EVENT_HANDLER_RE, '')
    .trim()
    .slice(0, maxLength);
}

function sanitizeValue(value, key = '', depth = 0) {
  if (depth > 12) return undefined;

  // Preserve password fields exactly (only enforce hard length/NUL limits) so
  // legitimate characters in a passphrase are never altered.
  if (PASSWORD_FIELD_RE.test(key)) {
    if (typeof value !== 'string') return value;
    return value.replace(/\0/g, '').slice(0, 128);
  }

  if (typeof value === 'string') return sanitizeString(value);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) {
    return value
      .slice(0, 500)
      .map((item) => sanitizeValue(item, '', depth + 1))
      .filter((item) => item !== undefined);
  }
  if (value && typeof value === 'object') {
    const clean = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      if (childKey === '__proto__' || childKey === 'constructor' || childKey === 'prototype') {
        continue;
      }
      const sanitized = sanitizeValue(childValue, childKey, depth + 1);
      if (sanitized !== undefined) clean[childKey] = sanitized;
    }
    return clean;
  }
  return value;
}

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
  );
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function sanitizeRequestBody(req, res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  next();
}

module.exports = {
  securityHeaders,
  sanitizeRequestBody,
  sanitizeString
};
