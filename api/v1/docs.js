'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const registry = require('./registry');

const router = express.Router();
const docsTestingLimit = rateLimit({
  windowMs: 60_000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ success: false, error: { code: 'DOCS_RATE_LIMITED', message: 'Documentation request limit reached. Retry later.' } })
});

function noStore(res) {
  res.set('Cache-Control', 'no-store');
}

router.get('/', (_req, res) => {
  noStore(res);
  const endpoints = registry.getRegistry();
  return res.json({
    success: true,
    name: 'DFS API',
    version: '1.1.0',
    schemaVersion: '1.0.0',
    endpointCount: endpoints.length,
    modules: registry.MODULES.map((name) => ({ name, endpointCount: endpoints.filter((item) => item.module === name).length })),
    links: {
      openapi: '/api/v1/docs/openapi.json',
      endpoints: '/api/v1/docs/endpoints',
      moduleEndpoints: '/api/v1/docs/endpoints/:module',
      buildUrl: '/api/v1/docs/build-url',
      validateRequest: '/api/v1/docs/validate-request'
    },
    testing: {
      mode: 'direct-browser',
      serverSideExecution: false,
      note: 'The documentation API validates request descriptions and builds registered URLs only. It never fetches a caller-supplied URL or proxies endpoint requests. The frontend should call the returned registered endpoint directly, attach the caller-supplied bearer key locally, and measure the real HTTP status, elapsed time, and response body.',
      measure: ['httpStatus', 'elapsedMs', 'responseBody'],
      binaryResponses: 'Display or download bytes according to the response Content-Type; do not attempt JSON parsing for successful image/audio/video responses.'
    },
    security: { secretValuesExposed: false, arbitraryUrlFetching: false, examplesAreLiveResults: false }
  });
});

router.get('/openapi.json', (_req, res) => {
  noStore(res);
  return res.json(registry.openApiDocument());
});

router.get('/endpoints', (_req, res) => {
  noStore(res);
  const endpoints = registry.getRegistry();
  return res.json({ success: true, total: endpoints.length, endpoints });
});

router.get('/endpoints/:module', (req, res) => {
  noStore(res);
  if (!registry.MODULES.includes(req.params.module)) {
    return res.status(404).json({ success: false, error: { code: 'UNKNOWN_MODULE', message: 'The requested module is not registered.', availableModules: registry.MODULES } });
  }
  const endpoints = registry.getRegistry().filter((item) => item.module === req.params.module);
  return res.json({ success: true, module: req.params.module, total: endpoints.length, endpoints });
});

router.post('/build-url', docsTestingLimit, (req, res) => {
  noStore(res);
  const result = registry.buildUrl(req.body);
  if (!result.success) return res.status(result.status || 400).json(result);
  return res.json(result);
});

router.post('/validate-request', docsTestingLimit, (req, res) => {
  noStore(res);
  const result = registry.validateRequest(req.body);
  return res.json({ success: true, ...result });
});

module.exports = router;
