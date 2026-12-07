'use strict';
const express = require('express');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const router = express.Router();

const COOKIE = 'rd_premium_session';
const SESSION_MS = 8 * 60 * 60 * 1000;
const PAGE = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const DATA_DIR = path.join(__dirname, 'data');
const CUSTOMER_FILE = path.join(DATA_DIR, 'customers.json');
const attempts = new Map();

function ownerEmails() {
  return String(process.env.PREMIUM_OWNER_EMAILS || '')
    .split(',').map(v => v.trim().toLowerCase()).filter(Boolean);
}
function ensureCustomerStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(CUSTOMER_FILE)) {
    fs.writeFileSync(CUSTOMER_FILE, JSON.stringify({ customers: [] }, null, 2), { mode: 0o600 });
  }
}
function readCustomers() {
  ensureCustomerStore();
  try {
    const data = JSON.parse(fs.readFileSync(CUSTOMER_FILE, 'utf8'));
    return Array.isArray(data.customers) ? data.customers : [];
  } catch {
    return [];
  }
}
function writeCustomers(customers) {
  ensureCustomerStore();
  const temp = CUSTOMER_FILE + '.tmp';
  fs.writeFileSync(temp, JSON.stringify({ customers }, null, 2), { mode: 0o600 });
  fs.renameSync(temp, CUSTOMER_FILE);
}
function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 32);
  return salt.toString('hex') + ':' + hash.toString('hex');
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
function cookies(header = '') {
  return Object.fromEntries(header.split(';').map(part => {
    const i = part.indexOf('=');
    return i < 0 ? ['', ''] : [part.slice(0, i).trim(), decodeURIComponent(part.slice(i + 1).trim())];
  }).filter(([key]) => key));
}
function sign(payload) {
  return crypto.createHmac('sha256', process.env.PREMIUM_SESSION_SECRET).update(payload).digest('base64url');
}
function sessionToken(email, role) {
  const payload = Buffer.from(JSON.stringify({ email, role, exp: Date.now() + SESSION_MS })).toString('base64url');
  return payload + '.' + sign(payload);
}
function readSession(req) {
  if (String(process.env.PREMIUM_SESSION_SECRET || '').length < 32) return null;
  try {
    const token = cookies(req.headers.cookie)[COOKIE];
    if (!token) return null;
    const [payload, signature] = token.split('.');
    if (!payload || !signature || !safeEqual(signature, sign(payload))) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.email || !['owner', 'customer'].includes(data.role) || !Number.isFinite(data.exp) || data.exp <= Date.now()) return null;
    if (data.role === 'owner' && !ownerEmails().includes(String(data.email).toLowerCase())) return null;
    if (data.role === 'customer') {
      const customer = readCustomers().find(c => c.email === String(data.email).toLowerCase() && c.status === 'active');
      if (!customer) return null;
    }
    return data;
  } catch { return null; }
}
function cookieFlags(req, maxAge) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const secure = req.secure || proto === 'https';
  return 'Path=/premium; HttpOnly; SameSite=Strict; Max-Age=' + maxAge + (secure ? '; Secure' : '');
}
function requireLogin(req, res, next) {
  const session = readSession(req);
  if (!session) return res.status(401).json({ success: false, error: 'Please sign in again.' });
  req.premiumUser = session;
  next();
}
function requireOwner(req, res, next) {
  return requireLogin(req, res, () => {
    if (req.premiumUser.role !== 'owner') return res.status(403).json({ success: false, error: 'Owner access only.' });
    next();
  });
}
function configured(res) {
  if (ownerEmails().length === 0 || !process.env.PREMIUM_PASSWORD_HASH ||
      String(process.env.PREMIUM_SESSION_SECRET || '').length < 32) {
    res.status(503).json({ success: false, error: 'Premium access is not configured. Ask the owner to check the server environment.' });
    return false;
  }
  return true;
}

router.get('/app.js', (_req, res) => res.type('application/javascript').sendFile(path.join(__dirname, 'app.js')));
router.get('/', (_req, res) => res.type('html').send(PAGE));

router.post('/api/register', async (req, res) => {
  if (!configured(res)) return;
  const email = String(req.body && req.body.email || '').trim().toLowerCase();
  const password = String(req.body && req.body.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ success: false, error: 'Enter a valid email address.' });
  if (ownerEmails().includes(email)) return res.status(409).json({ success: false, error: 'This email is an owner account. Please sign in.' });
  if (password.length < 10) return res.status(400).json({ success: false, error: 'Customer passwords must be at least 10 characters.' });
  const customers = readCustomers();
  if (customers.some(c => c.email === email)) return res.status(409).json({ success: false, error: 'This email already has a registration. Try signing in or contact the owner.' });
  customers.push({ email, passwordHash: hashPassword(password), status: 'pending', createdAt: new Date().toISOString() });
  writeCustomers(customers);
  return res.status(202).json({ success: true, pending: true, message: 'Registration received. Your account needs owner approval before Premium access is enabled.' });
});

router.post('/api/login', async (req, res) => {
  const now = Date.now();
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  let attempt = attempts.get(ip) || { count: 0, until: now + 900000 };
  if (attempt.until < now) attempt = { count: 0, until: now + 900000 };
  if (attempt.count >= 8) return res.status(429).json({ success: false, error: 'Too many attempts. Try again in 15 minutes.' });
  if (!configured(res)) return;
  const email = String(req.body && req.body.email || '').trim().toLowerCase();
  const password = String(req.body && req.body.password || '');
  let role = '';
  let valid = false;
  if (ownerEmails().includes(email)) {
    role = 'owner';
    valid = await verifyPassword(password, process.env.PREMIUM_PASSWORD_HASH);
  } else {
    const customer = readCustomers().find(c => c.email === email);
    if (customer && customer.status === 'active') {
      role = 'customer';
      valid = await verifyPassword(password, customer.passwordHash);
    } else if (customer && customer.status === 'pending') {
      return res.status(403).json({ success: false, error: 'Your registration is waiting for owner approval.' });
    }
  }
  if (!valid) {
    attempt.count += 1;
    attempts.set(ip, attempt);
    return res.status(401).json({ success: false, error: 'Email or password is incorrect, or this account is not approved.' });
  }
  attempts.delete(ip);
  res.setHeader('Set-Cookie', COOKIE + '=' + encodeURIComponent(sessionToken(email, role)) + '; ' + cookieFlags(req, 28800));
  return res.json({ success: true, email, role });
});

router.get('/api/session', (req, res) => {
  const session = readSession(req);
  res.json({ success: true, authenticated: Boolean(session), email: session ? session.email : null, role: session ? session.role : null });
});
router.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', COOKIE + '=; ' + cookieFlags(req, 0));
  res.json({ success: true });
});
router.get('/api/dashboard', requireLogin, (req, res) => {
  const result = {
    success: true,
    name: 'RedDragon Premium',
    email: req.premiumUser.email,
    role: req.premiumUser.role,
    services: {
      movies: Boolean(process.env.TMDB_API_READ_ACCESS_TOKEN),
      youtube: Boolean(process.env.YOUTUBE_API_KEY || process.env.YOUTUBE_COOKIES)
    }
  };
  if (req.premiumUser.role === 'owner') {
    result.pendingCustomers = readCustomers()
      .filter(c => c.status === 'pending')
      .map(c => ({ email: c.email, createdAt: c.createdAt }));
    result.activeCustomers = readCustomers()
      .filter(c => c.status === 'active')
      .map(c => ({ email: c.email, createdAt: c.createdAt }));
  }
  res.json(result);
});
router.post('/api/customers/create', requireOwner, (req, res) => {
  const email = String(req.body && req.body.email || '').trim().toLowerCase();
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
    return res.status(400).json({ success: false, error: 'Enter a valid customer email address.' });
  }
  if (ownerEmails().includes(email)) {
    return res.status(409).json({ success: false, error: 'That email is reserved for an owner account.' });
  }
  const customers = readCustomers();
  if (customers.some(c => c.email === email)) {
    return res.status(409).json({ success: false, error: 'This email already has a customer account or registration. Revoke/remove the existing record before creating another.' });
  }
  const loginCode = 'RD-' + crypto.randomBytes(12).toString('base64url');
  customers.push({
    email,
    passwordHash: hashPassword(loginCode),
    status: 'active',
    createdAt: new Date().toISOString(),
    createdBy: req.premiumUser.email,
    accessMethod: 'owner-issued-code'
  });
  writeCustomers(customers);
  return res.status(201).json({
    success: true,
    email,
    role: 'customer',
    loginCode,
    message: 'Customer account created. Copy this code now; it will not be shown again.'
  });
});

router.post('/api/customers/approve', requireOwner, (req, res) => {
  const email = String(req.body && req.body.email || '').trim().toLowerCase();
  const customers = readCustomers();
  const customer = customers.find(c => c.email === email);
  if (!customer) return res.status(404).json({ success: false, error: 'Customer registration not found.' });
  customer.status = 'active';
  customer.approvedAt = new Date().toISOString();
  writeCustomers(customers);
  res.json({ success: true, email, role: 'customer' });
});
router.post('/api/customers/revoke', requireOwner, (req, res) => {
  const email = String(req.body && req.body.email || '').trim().toLowerCase();
  const customers = readCustomers();
  const customer = customers.find(c => c.email === email);
  if (!customer) return res.status(404).json({ success: false, error: 'Customer account not found.' });
  customer.status = 'revoked';
  customer.revokedAt = new Date().toISOString();
  writeCustomers(customers);
  res.json({ success: true, email, role: 'revoked' });
});
module.exports = router;
