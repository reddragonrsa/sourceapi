'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const modulesHandler = require('./api/v1/modules');
const moviesHandler = require('./api/v1/movies');
const { requireBotApiKey, requireConfiguredBotApiKey, requireAIKey } = require('./api/v1/auth');
const premiumRouter = require('./premium');

function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map((value) => value.trim()) : '*' }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/', rateLimit({ windowMs: 60_000, limit: process.env.NODE_ENV === 'test' ? 1000 : 90, standardHeaders: 'draft-7', legacyHeaders: false }));

  app.get('/api', (_req, res) => res.json({ success: true, name: 'DFS API', version: '1.1.0', status: 'online', port: Number(process.env.PORT) || 6988, endpoints: ['/api/v1/modules', '/api/v1/docs', '/api/v1/ai', '/api/v1/auto-reply', '/api/v1/images', '/api/v1/anime', '/api/v1/tools', '/api/v1/movies', '/api/v1/youtube', '/api/v1/downloaders', '/api/v1/apk'] }));
  app.get('/api/v1/modules', modulesHandler);
  app.use('/api/v1/docs', require('./api/v1/docs'));

  app.use('/api/v1/ai', requireAIKey, require('./api/v1/ai'));
  app.use('/api/v1/auto-reply', requireAIKey, require('./api/v1/auto-reply'));
  const imagesRouter = require('./api/v1/images');
  app.use('/api/v1/images', requireBotApiKey, imagesRouter);
  app.use('/api/v1/image', requireBotApiKey, imagesRouter);
  app.use('/api/v1/anime', requireBotApiKey, require('./api/v1/anime'));
  app.use('/api/v1/tools', requireAIKey, require('./api/v1/text-tools'));
  app.get('/api/v1/movies', requireBotApiKey, moviesHandler);

  app.use('/api/v1/youtube', requireBotApiKey);
  app.get('/api/v1/youtube/inspect', require('./api/v1/download/inspect'));
  app.use('/api/v1/youtube', require('./api/v1/youtube'));
  app.use('/api/v1/downloaders', requireConfiguredBotApiKey, require('./api/v1/downloaders'));
  app.use('/api/v1/apk', requireBotApiKey, require('./api/v1/apk'));
  app.use('/premium', premiumRouter);

  app.use((req, res) => res.status(404).json({ success: false, error: 'Endpoint not found', path: req.path }));
  return app;
}

module.exports = { createApp };
