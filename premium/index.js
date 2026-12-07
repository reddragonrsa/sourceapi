'use strict';

const express = require('express');
const fs = require('node:fs');
const path = require('node:path');

const router = express.Router();
const PAGE = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

// Public dashboard page. No login, password, session cookie, or API key is required.
router.get('/', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(PAGE);
});

// Public, read-only configuration status. Never return secret values.
router.get('/api/dashboard', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    success: true,
    name: 'RedDragon Premium',
    access: 'public',
    services: {
      movies: Boolean(process.env.TMDB_API_READ_ACCESS_TOKEN),
      youtube: Boolean(process.env.YOUTUBE_API_KEY || process.env.YOUTUBE_COOKIES)
    },
    note: 'Public configuration status only. Secret values are never sent to the browser.'
  });
});

module.exports = router;
