'use strict';

const express = require('express');
const fs = require('node:fs');
const path = require('node:path');

const router = express.Router();
const PAGE = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const { getModulesStatus } = require('../api/v1/modules');

// Public dashboard page. No login, password, session cookie, or API key is required.
router.get('/', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(PAGE);
});

// Public, read-only configuration status. Never return secret values.
router.get('/api/dashboard', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const status = await getModulesStatus();
    return res.json({
      ...status,
      name: 'RedDragon RSA',
      access: 'public',
      note: 'Provider readiness only. Secret values are never sent to the browser.'
    });
  } catch {
    return res.status(503).json({ success: false, error: 'Module status is temporarily unavailable.' });
  }
});

module.exports = router;
