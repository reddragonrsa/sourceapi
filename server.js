'use strict';
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const fs = require('node:fs');
const path = require('node:path');
const premiumRouter = require('./premium');
const { getModules } = require('./api/v1/module-status');

const app = express();
const PORT = 6988;
const allowedOrigins = (process.env.CORS_ORIGIN || '*').split(',').map(value => value.trim()).filter(Boolean);
function originAllowed(origin) {
  if (!origin || allowedOrigins.includes('*')) return true;
  let host;
  try { host = new URL(origin).hostname.toLowerCase(); } catch { return false; }
  return allowedOrigins.some(entry => {
    if (entry === origin) return true;
    if (entry === 'https://*.vercel.app') return new URL(origin).protocol === 'https:' && host.endsWith('.vercel.app');
    if (entry.startsWith('https://*.')) return new URL(origin).protocol === 'https:' && host.endsWith(entry.slice('https://*'.length).toLowerCase());
    return false;
  });
}
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin(origin, callback) { callback(null, originAllowed(origin) ? origin || '*' : false); }, credentials: false, methods: ['GET', 'POST', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization', 'Accept'] }));
app.use(express.json({ limit: '1mb' }));
app.use('/api/', rateLimit({ windowMs: 60_000, limit: 90, standardHeaders: 'draft-7', legacyHeaders: false }));

const health = () => ({ success: true, name: 'DFS API', version: '1.1.0', status: 'online', port: PORT, modules: getModules() });
app.get(['/api', '/api/health', '/api/v1/health'], (_req, res) => res.json(health()));
app.get('/api/v1/modules', (_req, res) => res.json({ success: true, name: 'DFS API', total: getModules().length, modules: getModules() }));

app.use('/api/v1/ai', require('./api/v1/ai'));
app.use('/api/v1/anime', require('./api/v1/anime'));
app.use('/api/v1/images', require('./api/v1/images'));
app.use('/api/v1/bot', require('./api/v1/bot'));
app.use('/api/v1/tools', require('./api/v1/tools'));
app.get('/api/v1/movies', require('./api/v1/movies'));

const apkPath = path.join(__dirname, 'api/v1/apk.js');
if (fs.existsSync(apkPath)) app.use('/api/v1/apk', require(apkPath));
else console.warn('APK router source is not present; preserving the APK migration and reporting it unavailable.');

const youtubePath = path.join(__dirname, 'api/v1/youtube.js');
if (fs.existsSync(youtubePath)) app.use('/api/v1/youtube', require(youtubePath));
else {
  const inspect = require('./api/v1/download/inspect');
  app.get('/api/v1/youtube', (req, res) => inspect(req, res));
  app.get('/api/v1/download/inspect', (req, res) => inspect(req, res));
  console.warn('YouTube downloader source is not present; metadata inspection is available, media downloads are not.');
}

// Private owner dashboard. Keep this before the generic 404 handler.
app.use('/premium', premiumRouter);
app.use((req, res) => res.status(404).json({ success: false, error: 'Endpoint not found', path: req.path }));

if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => console.log(`DFS API listening on port ${PORT}`));
}
module.exports = app;
