'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const modulesHandler = require('./api/v1/modules');
const moviesHandler = require('./api/v1/movies');
const premiumRouter = require('./premium');

function optionalRouter(modulePath, endpoint, moduleName) {
  try { return require(modulePath); }
  catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND' || !String(error.message).includes(modulePath.slice(2))) throw error;
    console.warn(`[startup] ${moduleName} route missing in this checkout; endpoint will report unavailable.`);
    const router = express.Router();
    router.use((_req, res) => res.status(503).json({ success: false, code: 'MODULE_UNAVAILABLE', error: `${moduleName} route is not present in this repository branch.`, endpoint }));
    return router;
  }
}

function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map((value) => value.trim()) : '*' }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/', rateLimit({ windowMs: 60_000, limit: 90, standardHeaders: 'draft-7', legacyHeaders: false }));

  app.get('/api', (_req, res) => res.json({ success: true, name: 'DFS API', version: '1.1.0', status: 'online', port: Number(process.env.PORT) || 6988, endpoints: ['/api/v1/modules', '/api/v1/ai', '/api/v1/images', '/api/v1/anime', '/api/v1/tools', '/api/v1/movies', '/api/v1/youtube', '/api/v1/apk'] }));
  app.get('/api/v1/modules', modulesHandler);

  app.use('/api/v1/ai', require('./api/v1/ai'));
  const imagesRouter = require('./api/v1/images');
  app.use('/api/v1/images', imagesRouter);
  app.use('/api/v1/image', imagesRouter);
  app.use('/api/v1/anime', require('./api/v1/anime'));
  app.use('/api/v1/tools', require('./api/v1/text-tools'));
  app.get('/api/v1/movies', moviesHandler);

  app.get('/api/v1/youtube/inspect', require('./api/v1/download/inspect'));
  app.use('/api/v1/youtube', optionalRouter('./api/v1/youtube', '/api/v1/youtube', 'YouTube'));
  app.use('/api/v1/apk', optionalRouter('./api/v1/apk', '/api/v1/apk', 'APK/Aptoide'));
  app.use('/premium', premiumRouter);

  app.use((req, res) => res.status(404).json({ success: false, error: 'Endpoint not found', path: req.path }));
  return app;
}

module.exports = { createApp };
