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
  if (ownerEmails().length === 0 ||
      String(process.env.PREMIUM_SESSION_SECRET || '').length < 32 ||
      !process.env.RESEND_API_KEY || !process.env.PREMIUM_EMAIL_FROM) {
    res.status(503).json({ success: false, error: 'Email sign-in is not configured. Ask the owner to check the server environment.' });
    return false;
  }
  return true;
}
const emailChallenges = new Map();
const emailRequestLimits = new Map();
function otpDigest(email, code) {
  return crypto.createHmac('sha256', process.env.PREMIUM_SESSION_SECRET)
    .update(email + ':' + code).digest('hex');
}
async function sendLoginCode(email, code) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.PREMIUM_EMAIL_FROM,
      to: [email],
      subject: 'Your RedDragon RSA sign-in code',
      text: 'Your RedDragon RSA verification code is ' + code + '. It expires in 10 minutes. If you did not request it, ignore this email.',
      html: '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:28px;background:#071018;color:#efffff;border-radius:16px"><h2 style="color:#58e5e8">RedDragon RSA</h2><p>Your sign-in verification code is:</p><div style="font-size:34px;font-weight:800;letter-spacing:9px;color:#b8ff66;padding:16px 0">' + code + '</div><p>This code expires in 10 minutes. If you did not request it, ignore this email.</p></div>'
    })
  });
  if (!response.ok) throw new Error('Resend email delivery failed');
}

router.get('/app.js', (_req, res) => res.type('application/javascript').sendFile(path.join(__dirname, 'app.js')));
router.get('/', (_req, res) => res.type('html').send(PAGE));


function oauthCookie(name, value, req, maxAge) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const secure = req.secure || proto === 'https';
  return name + '=' + encodeURIComponent(value) + '; Path=/premium; HttpOnly; SameSite=Lax; Max-Age=' + maxAge + (secure ? '; Secure' : '');
}
function oauthConfig(provider) {
  const prefix = provider.toUpperCase();
  return {
    clientId: process.env[prefix + '_CLIENT_ID'],
    clientSecret: process.env[prefix + '_CLIENT_SECRET'],
    callbackUrl: process.env[prefix + '_CALLBACK_URL'] ||
      ('https://backend.reddragonrsa.com/premium/auth/' + provider + '/callback')
  };
}
function oauthStart(provider, req, res) {
  const config = oauthConfig(provider);
  if (!config.clientId || !config.clientSecret) {
    return res.redirect('/premium/?oauth=' + provider + '-not-configured');
  }
  const state = crypto.randomBytes(32).toString('base64url');
  const cookiesToSet = [oauthCookie('rd_oauth_state', state, req, 600)];
  let url;
  if (provider === 'google') {
    const verifier = crypto.randomBytes(48).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    cookiesToSet.push(oauthCookie('rd_oauth_verifier', verifier, req, 600));
    url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256'
    }).toString();
  } else {
    url = new URL('https://github.com/login/oauth/authorize');
    url.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.callbackUrl,
      scope: 'read:user user:email',
      state
    }).toString();
  }
  res.setHeader('Set-Cookie', cookiesToSet);
  return res.redirect(url.toString());
}
async function oauthCallback(provider, req, res) {
  const config = oauthConfig(provider);
  const jar = cookies(req.headers.cookie);
  const clearCookies = [
    oauthCookie('rd_oauth_state', '', req, 0),
    oauthCookie('rd_oauth_verifier', '', req, 0)
  ];
  res.setHeader('Set-Cookie', clearCookies);
  const state = String(req.query.state || '');
  if (!state || !jar.rd_oauth_state || !safeEqual(state, jar.rd_oauth_state)) {
    return res.redirect('/premium/?oauth=oauth-state-invalid');
  }
  if (!config.clientId || !config.clientSecret || !process.env.PREMIUM_SESSION_SECRET ||
      String(process.env.PREMIUM_SESSION_SECRET).length < 32 || ownerEmails().length === 0) {
    return res.redirect('/premium/?oauth=oauth-not-configured');
  }
  if (req.query.error) return res.redirect('/premium/?oauth=oauth-failed');
  const code = String(req.query.code || '');
  if (!code) return res.redirect('/premium/?oauth=oauth-failed');

  let email = '';
  if (provider === 'google') {
    const body = new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.callbackUrl,
      grant_type: 'authorization_code',
      code_verifier: jar.rd_oauth_verifier || ''
    });
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token) throw new Error('Google token exchange failed');
    const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: 'Bearer ' + tokenData.access_token }
    });
    const profile = await profileResponse.json();
    if (!profileResponse.ok || profile.email_verified !== true) {
      return res.redirect('/premium/?oauth=oauth-email-unverified');
    }
    email = String(profile.email || '').trim().toLowerCase();
  } else {
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'RedDragon-Premium'
      },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: config.callbackUrl
      })
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token) throw new Error('GitHub token exchange failed');
    const emailResponse = await fetch('https://api.github.com/user/emails', {
      headers: {
        Authorization: 'Bearer ' + tokenData.access_token,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'RedDragon-Premium'
      }
    });
    const emails = await emailResponse.json();
    if (!emailResponse.ok || !Array.isArray(emails)) throw new Error('GitHub email lookup failed');
    const primary = emails.find(item => item.primary === true && item.verified === true);
    if (!primary) return res.redirect('/premium/?oauth=oauth-email-unverified');
    email = String(primary.email || '').trim().toLowerCase();
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.redirect('/premium/?oauth=oauth-email-unverified');
  }
  let role = '';
  if (ownerEmails().includes(email)) {
    role = 'owner';
  } else {
    const customers = readCustomers();
    let customer = customers.find(item => item.email === email);
    if (!customer) {
      customer = {
        email,
        passwordHash: '',
        status: 'pending',
        createdAt: new Date().toISOString(),
        accessMethod: 'oauth',
        authProviders: [provider]
      };
      customers.push(customer);
      writeCustomers(customers);
      return res.redirect('/premium/?oauth=pending');
    }
    customer.authProviders = Array.from(new Set([...(customer.authProviders || []), provider]));
    writeCustomers(customers);
    if (customer.status === 'pending') return res.redirect('/premium/?oauth=pending');
    if (customer.status !== 'active') return res.redirect('/premium/?oauth=revoked');
    role = 'customer';
  }
  res.setHeader('Set-Cookie', [...clearCookies, COOKIE + '=' + encodeURIComponent(sessionToken(email, role)) + '; ' + cookieFlags(req, 28800)]);
  return res.redirect('/premium/?oauth=success');
}

router.get('/auth/google', (req, res) => oauthStart('google', req, res));
router.get('/auth/github', (req, res) => oauthStart('github', req, res));
router.get('/auth/google/callback', (req, res, next) => {
  oauthCallback('google', req, res).catch(next);
});
router.get('/auth/github/callback', (req, res, next) => {
  oauthCallback('github', req, res).catch(next);
});

router.post('/api/email/request-code', async (req, res) => {
  if (!configured(res)) return;
  const email = String(req.body && req.body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ success: false, error: 'Enter a valid email address.' });
  const now = Date.now();
  const last = emailRequestLimits.get(email);
  if (last && now - last < 60000) return res.status(429).json({ success: false, error: 'Please wait one minute before requesting another code.' });
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const ipKey = 'ip:' + ip;
  const ipLimit = emailRequestLimits.get(ipKey) || { count: 0, start: now };
  if (now - ipLimit.start > 900000) { ipLimit.count = 0; ipLimit.start = now; }
  if (ipLimit.count >= 10) return res.status(429).json({ success: false, error: 'Too many code requests. Try again later.' });
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  try {
    await sendLoginCode(email, code);
    emailChallenges.set(email, { digest: otpDigest(email, code), expiresAt: now + 600000, attempts: 0 });
    emailRequestLimits.set(email, now);
    ipLimit.count += 1;
    emailRequestLimits.set(ipKey, ipLimit);
    return res.json({ success: true, message: 'A sign-in code has been sent if this address is eligible. Check your inbox.' });
  } catch {
    return res.status(502).json({ success: false, error: 'We could not send your code right now. Please try again later.' });
  }
});

router.post('/api/email/verify-code', (req, res) => {
  if (!configured(res)) return;
  const email = String(req.body && req.body.email || '').trim().toLowerCase();
  const code = String(req.body && req.body.code || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ success: false, error: 'Enter your email address and the 6-digit code.' });
  }
  const challenge = emailChallenges.get(email);
  if (!challenge || challenge.expiresAt <= Date.now()) {
    emailChallenges.delete(email);
    return res.status(401).json({ success: false, error: 'That code has expired. Request a new one.' });
  }
  challenge.attempts += 1;
  if (challenge.attempts > 5) {
    emailChallenges.delete(email);
    return res.status(429).json({ success: false, error: 'Too many incorrect attempts. Request a new code.' });
  }
  if (!safeEqual(challenge.digest, otpDigest(email, code))) return res.status(401).json({ success: false, error: 'The verification code is incorrect.' });
  emailChallenges.delete(email);
  if (ownerEmails().includes(email)) {
    res.setHeader('Set-Cookie', COOKIE + '=' + encodeURIComponent(sessionToken(email, 'owner')) + '; ' + cookieFlags(req, 28800));
    return res.json({ success: true, email, role: 'owner' });
  }
  const customers = readCustomers();
  let customer = customers.find(item => item.email === email);
  if (!customer) {
    customer = { email, passwordHash: '', status: 'pending', createdAt: new Date().toISOString(), accessMethod: 'email-otp' };
    customers.push(customer);
    writeCustomers(customers);
    return res.status(202).json({ success: true, pending: true, message: 'Your email is verified. Your Premium registration is waiting for owner approval.' });
  }
  if (customer.status === 'pending') return res.status(202).json({ success: true, pending: true, message: 'Your Premium registration is waiting for owner approval.' });
  if (customer.status !== 'active') return res.status(403).json({ success: false, error: 'This customer account has been revoked. Contact the owner.' });
  res.setHeader('Set-Cookie', COOKIE + '=' + encodeURIComponent(sessionToken(email, 'customer')) + '; ' + cookieFlags(req, 28800));
  return res.json({ success: true, email, role: 'customer' });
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
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ success: false, error: 'Enter a valid customer email address.' });
  if (ownerEmails().includes(email)) return res.status(409).json({ success: false, error: 'That email is reserved for an owner account.' });
  const customers = readCustomers();
  if (customers.some(c => c.email === email)) return res.status(409).json({ success: false, error: 'This email already has a customer account or registration.' });
  customers.push({ email, passwordHash: '', status: 'active', createdAt: new Date().toISOString(), createdBy: req.premiumUser.email, accessMethod: 'email-otp' });
  writeCustomers(customers);
  return res.status(201).json({ success: true, email, role: 'customer', message: 'Premium customer created. They can sign in using a code sent to their email.' });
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
