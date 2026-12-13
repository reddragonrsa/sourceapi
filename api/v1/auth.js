'use strict';

const { timingSafeEqual } = require('node:crypto');

function requireAIKey(req, res, next) {
  const expectedKeys = [process.env.DFS_BOT_API_KEY, process.env.AI_API_KEY].filter(Boolean);
  if (!expectedKeys.length) {
    return res.status(503).json({ success: false, error: { code: 'AI_ACCESS_NOT_CONFIGURED', message: 'AI API access is not configured on this server.' } });
  }
  const header = req.get('authorization') || '';
  const supplied = header.startsWith('Bearer ') ? header.slice(7) : '';
  const a = Buffer.from(supplied);
  const matched = expectedKeys.some((expected) => {
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  });
  if (!matched) {
    return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'A valid backend API credential is required.' } });
  }
  return next();
}

function requireBotApiKey(req, res, next) {
  const expected = process.env.DFS_BOT_API_KEY;
  if (!expected) {
    return res.status(503).json({ success: false, error: { code: 'API_AUTH_NOT_CONFIGURED', message: 'Backend API authentication is not configured.' } });
  }
  const header = req.get('authorization') || '';
  const supplied = header.startsWith('Bearer ') ? header.slice(7) : '';
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'A valid backend API credential is required.' } });
  }
  return next();
}

function requireConfiguredBotApiKey(req, res, next) {
  if (!process.env.DFS_BOT_API_KEY) {
    return res.status(503).json({ success: false, error: { code: 'API_AUTH_NOT_CONFIGURED', message: 'Set DFS_BOT_API_KEY before enabling authenticated downloader endpoints.' } });
  }
  return requireBotApiKey(req, res, next);
}

module.exports = { requireAIKey, requireBotApiKey, requireConfiguredBotApiKey };
