'use strict';
const express = require('express');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const router = express.Router();
const COOKIE = 'rd_premium_session';
const SESSION_MS = 8 * 60 * 60 * 1000;
const PAGE = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const attempts = new Map();

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function cookies(header = '') {
  return Object.fromEntries(header.split(';').map(part => {
    const i = part.indexOf('=');
    return i < 0 ? ['', ''] : [part.slice(0, i).trim(), decodeURIComponent(part.slice(i + 1).trim())];
  }).filter(([key]) => key));
}
function sign(payload) {
  return crypto.createHmac('sha256', process.env.PREMIUM_SESSION_SECRET).update(payload).digest('base64url');
}
function sessionToken(username) {
  const payload = Buffer.from(JSON.stringify({ username, exp: Date.now() + SESSION_MS })).toString('base64url');
  return payload + '.' + sign(payload);
}
function readSession(req) {
  if (!process.env.PREMIUM_SESSION_SECRET) return null;
  try {
    const token = cookies(req.headers.cookie)[COOKIE];
    if (!token) return null;
    const [payload, signature] = token.split('.');
    if (!payload || !signature || !safeEqual(signature, sign(payload))) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.username && Number.isFinite(data.exp) && data.exp > Date.now() ? data : null;
  } catch { return null; }
}
function cookieFlags(req, maxAge) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const secure = req.secure || proto === 'https';
  return 'Path=/premium; HttpOnly; SameSite=Strict; Max-Age=' + maxAge + (secure ? '; Secure' : '');
}
function verifyPassword(password, encoded) {
  return new Promise(resolve => {
    const [salt, expected] = String(encoded || '').split(':');
    if (!salt || !expected || !/^[a-f0-9]{32}$/i.test(salt) || !/^[a-f0-9]{64}$/i.test(expected)) return resolve(false);
    crypto.scrypt(String(password), Buffer.from(salt, 'hex'), 32, (err, derived) => {
      resolve(!err && safeEqual(derived.toString('hex'), expected));
    });
  });
}
function requireLogin(req, res, next) {
  const session = readSession(req);
  if (!session) return res.status(401).json({ success: false, error: 'Please sign in again.' });
  req.premiumUser = session.username;
  next();
}
router.get('/', (_req, res) => res.type('html').send(PAGE));
router.post('/api/login', async (req, res) => {
  const now = Date.now();
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  let attempt = attempts.get(ip) || { count: 0, until: now + 900000 };
  if (attempt.until < now) attempt = { count: 0, until: now + 900000 };
  if (attempt.count >= 8) return res.status(429).json({ success: false, error: 'Too many attempts. Try again in 15 minutes.' });
  const username = String(req.body && req.body.username || '').trim();
  const password = String(req.body && req.body.password || '');
  const configuredUser = process.env.PREMIUM_USERNAME || '';
  const hash = process.env.PREMIUM_PASSWORD_HASH || '';
  if (!configuredUser || !hash || String(process.env.PREMIUM_SESSION_SECRET || '').length < 32) {
    return res.status(503).json({ success: false, error: 'Premium login is not configured on the server yet.' });
  }
  const valid = safeEqual(username, configuredUser) && await verifyPassword(password, hash);
  if (!valid) {
    attempt.count += 1;
    attempts.set(ip, attempt);
    return res.status(401).json({ success: false, error: 'Username or password is incorrect.' });
  }
  attempts.delete(ip);
  res.setHeader('Set-Cookie', COOKIE + '=' + encodeURIComponent(sessionToken(configuredUser)) + '; ' + cookieFlags(req, 28800));
  return res.json({ success: true, username: configuredUser });
});
router.get('/api/session', (req, res) => {
  const session = readSession(req);
  res.json({ success: true, authenticated: Boolean(session), username: session ? session.username : null });
});
router.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', COOKIE + '=; ' + cookieFlags(req, 0));
  res.json({ success: true });
});
router.get('/api/dashboard', requireLogin, (_req, res) => {
  res.json({
    success: true,
    name: 'RedDragon Premium',
    services: {
      movies: Boolean(process.env.TMDB_API_READ_ACCESS_TOKEN),
      youtube: Boolean(process.env.YOUTUBE_API_KEY || process.env.YOUTUBE_COOKIES),
      apiKeyVault: Boolean(process.env.PREMIUM_SESSION_SECRET)
    },
    note: 'Configuration status only. Secret values are never sent to the browser.'
  });
});
module.exports = router;
