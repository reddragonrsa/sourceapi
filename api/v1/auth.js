'use strict';

const { timingSafeEqual } = require('node:crypto');

function requireAIKey(req, res, next) {
  const expected = process.env.AI_API_KEY;
  if (!expected) {
    return res.status(503).json({ success: false, error: { code: 'AI_ACCESS_NOT_CONFIGURED', message: 'AI API access is not configured on this server.' } });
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

module.exports = { requireAIKey };
