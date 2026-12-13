'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createApp } = require('../app');
const registry = require('../api/v1/registry');

const originalEnv = { ...process.env };
let server;
let base;

function request(method, pathname, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const req = http.request(`${base}${pathname}`, { method, headers: data ? { 'content-type': 'application/json', 'content-length': data.length } : {} }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString();
        let parsed = raw;
        try { parsed = JSON.parse(raw); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, body: parsed });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function normalize(path) { return String(path).replace(/\/$/, '') || '/'; }
function expressToRegistryPath(path) { return normalize(path); }

function mountedRoutes(app) {
  const found = [];
  for (const layer of app.router.stack) {
    if (layer.route) {
      for (const method of Object.keys(layer.route.methods)) if (['get', 'post'].includes(method)) found.push(`${method.toUpperCase()} ${normalize(layer.route.path)}`);
      continue;
    }
    if (!layer.handle?.stack || !layer.rawPath) continue;
    for (const child of layer.handle.stack) {
      if (!child.route) continue;
      const path = normalize(`${layer.rawPath}${child.route.path === '/' ? '/' : child.route.path}`);
      for (const method of Object.keys(child.route.methods)) if (['get', 'post'].includes(method)) found.push(`${method.toUpperCase()} ${path}`);
    }
  }
  return [...new Set(found)].sort();
}

function registryRoutes() {
  return [...new Set(registry.getDefinitions().map((item) => `${item.method} ${expressToRegistryPath(item.path)}`))].sort();
}

test.before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.DFS_BOT_API_KEY = 'test-docs-secret-not-for-output';
  process.env.AI_API_KEY = 'test-docs-ai-secret-not-for-output';
  process.env.PUBLIC_API_BASE_URL = 'https://api.example.test';
  delete process.env.HF_TOKEN;
  delete process.env.TMDB_API_READ_ACCESS_TOKEN;
  delete process.env.GOOGLE_CSE_API_KEY;
  delete process.env.GOOGLE_CSE_ID;
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
  for (const [key, value] of Object.entries(originalEnv)) process.env[key] = value;
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('registry paths and methods match all mounted app routes, including image aliases and docs', async () => {
  const app = createApp();
  assert.deepEqual(registryRoutes(), mountedRoutes(app));
  const routes = registry.getDefinitions();
  assert.ok(routes.length >= 40);
  assert.ok(routes.some((item) => item.path === '/api/v1/image/search'));
  assert.ok(routes.some((item) => item.path === '/api/v1/downloaders/:platform/resolve'));
  assert.equal(routes.some((item) => item.path === '/api/v1/future-feature'), false);
});

test('docs index, endpoint metadata, module filter and OpenAPI are frontend-consumable and secret-free', async () => {
  const index = await request('GET', '/api/v1/docs');
  assert.equal(index.status, 200);
  assert.equal(index.body.testing.mode, 'direct-browser');
  assert.equal(index.body.testing.serverSideExecution, false);
  assert.ok(index.body.endpointCount >= 40);

  const list = await request('GET', '/api/v1/docs/endpoints');
  assert.equal(list.status, 200);
  assert.equal(list.body.total, index.body.endpointCount);
  const youtube = list.body.endpoints.find((item) => item.id === 'youtube.search');
  assert.equal(youtube.method, 'GET');
  assert.deepEqual(youtube.queryParameters.required.map((field) => field.name), ['q']);
  assert.ok(youtube.requestExample.request.url.includes('/api/v1/youtube/search?q=Adele'));
  assert.equal(youtube.exampleType, 'illustrative');
  assert.ok(youtube.requestExample.response.kind === 'illustrative');
  const ai = list.body.endpoints.find((item) => item.id === 'ai.chat');
  assert.equal(ai.configuration.status, 'requires_config');
  assert.equal(ai.configuration.authenticationConfigured, true);
  const images = list.body.endpoints.find((item) => item.id === 'images.search');
  assert.equal(images.configuration.requiredEnvironment.find((item) => item.name === 'GOOGLE_CSE_API_KEY').configured, false);
  assert.equal(JSON.stringify(list.body).includes('test-docs-secret-not-for-output'), false);
  assert.equal(JSON.stringify(list.body).includes('test-docs-ai-secret-not-for-output'), false);

  const module = await request('GET', '/api/v1/docs/endpoints/youtube');
  assert.equal(module.status, 200);
  assert.ok(module.body.total >= 4);
  const invalidModule = await request('GET', '/api/v1/docs/endpoints/not-a-module');
  assert.equal(invalidModule.status, 404);

  const openapi = await request('GET', '/api/v1/docs/openapi.json');
  assert.equal(openapi.status, 200);
  assert.equal(openapi.body.openapi, '3.1.0');
  assert.ok(openapi.body.paths['/api/v1/youtube/search'].get);
  assert.ok(openapi.body.paths['/api/v1/anime/{id}'].get);
});

test('URL builder encodes multiple query parameters and interpolates registered path parameters', async () => {
  const built = await request('POST', '/api/v1/docs/build-url', {
    endpoint: '/api/v1/anime/search', method: 'GET', query: { q: 'Adele & Beyoncé', limit: 5, page: 2 }
  });
  assert.equal(built.status, 200);
  assert.equal(built.body.method, 'GET');
  const parsed = new URL(built.body.url);
  assert.equal(parsed.origin, 'https://api.example.test');
  assert.equal(parsed.pathname, '/api/v1/anime/search');
  assert.equal(parsed.searchParams.get('q'), 'Adele & Beyoncé');
  assert.equal(parsed.searchParams.get('limit'), '5');
  assert.equal(parsed.searchParams.get('page'), '2');
  assert.equal(built.body.body, null);
  assert.equal(built.body.execution.performed, false);

  const detail = await request('POST', '/api/v1/docs/build-url', {
    endpoint: '/api/v1/anime/:id', method: 'GET', pathParams: { id: 42 }
  });
  assert.equal(detail.status, 200);
  assert.equal(new URL(detail.body.url).pathname, '/api/v1/anime/42');
});

test('validator rejects unknown routes, parameter names, bad values and missing conditional fields', async () => {
  const invalidEndpoint = await request('POST', '/api/v1/docs/validate-request', { endpoint: 'https://attacker.example', method: 'GET' });
  assert.equal(invalidEndpoint.status, 200);
  assert.equal(invalidEndpoint.body.valid, false);
  assert.equal(invalidEndpoint.body.execution?.performed, undefined);

  const malformedPath = await request('POST', '/api/v1/docs/validate-request', { endpoint: '/api/v1/anime/%E0%A4%A', method: 'GET' });
  assert.equal(malformedPath.status, 200);
  assert.equal(malformedPath.body.valid, false);
  assert.match(malformedPath.body.errors.join(' '), /must be an integer/);

  const invalidQuery = await request('POST', '/api/v1/docs/build-url', {
    endpoint: '/api/v1/youtube/search', method: 'GET', query: { q: 'Adele', url: 'https://example.com' }
  });
  assert.equal(invalidQuery.status, 400);
  assert.match(invalidQuery.body.validation.errors.join(' '), /not a supported field/);

  const missingQuery = await request('POST', '/api/v1/docs/validate-request', {
    endpoint: '/api/v1/youtube/search', method: 'GET', query: { q: 'x' }
  });
  assert.equal(missingQuery.body.valid, false);
  assert.match(missingQuery.body.errors.join(' '), /at least 2 characters/);

  const conditionalMovie = await request('POST', '/api/v1/docs/validate-request', {
    endpoint: '/api/v1/movies', method: 'GET', query: { action: 'search', type: 'movie' }
  });
  assert.equal(conditionalMovie.body.valid, false);
  assert.match(conditionalMovie.body.errors.join(' '), /query.q is required/);

  const privateMedia = await request('POST', '/api/v1/docs/validate-request', {
    endpoint: '/api/v1/downloaders/direct/resolve', method: 'GET', query: { url: 'https://127.0.0.1/private.mp4' }
  });
  assert.equal(privateMedia.body.valid, false);
  assert.match(privateMedia.body.errors.join(' '), /private host/);
});

test('POST body validation supports conditional AI fields and multipart upload names', async () => {
  const missingTranslate = await request('POST', '/api/v1/docs/validate-request', {
    endpoint: '/api/v1/ai/tasks', method: 'POST', body: { task: 'translate', input: 'Hello' }
  });
  assert.equal(missingTranslate.body.valid, false);
  assert.match(missingTranslate.body.errors.join(' '), /targetLanguage is required/);

  const translate = await request('POST', '/api/v1/docs/build-url', {
    endpoint: '/api/v1/tools/translate', method: 'POST', body: { text: 'Hello', targetLanguage: 'isiXhosa' }
  });
  assert.equal(translate.status, 200);
  assert.equal(translate.body.url, 'https://api.example.test/api/v1/tools/translate');
  assert.equal(translate.body.body.targetLanguage, 'isiXhosa');
  assert.equal(translate.body.contentType, 'application/json');

  const visionMissingFile = await request('POST', '/api/v1/docs/validate-request', {
    endpoint: '/api/v1/ai/vision', method: 'POST', files: []
  });
  assert.equal(visionMissingFile.body.valid, false);
  const visionReady = await request('POST', '/api/v1/docs/validate-request', {
    endpoint: '/api/v1/ai/vision', method: 'POST', files: ['image'], body: { prompt: 'Describe it.' }
  });
  assert.equal(visionReady.body.valid, true);
});

test('URL builder reports missing public base configuration without guessing a host', async () => {
  const previous = process.env.PUBLIC_API_BASE_URL;
  delete process.env.PUBLIC_API_BASE_URL;
  try {
    const result = await request('POST', '/api/v1/docs/build-url', { endpoint: '/api/v1/apk/search', method: 'GET', query: { q: 'whatsapp' } });
    assert.equal(result.status, 503);
    assert.equal(result.body.error.code, 'PUBLIC_API_BASE_URL_NOT_CONFIGURED');
    assert.equal(JSON.stringify(result.body).includes('test-docs-secret-not-for-output'), false);
  } finally { process.env.PUBLIC_API_BASE_URL = previous; }
});

test('documentation URL builder and validator have a dedicated production rate limit', async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const docsModulePath = require.resolve('../api/v1/docs');
  const oldDocsModule = require.cache[docsModulePath];
  delete require.cache[docsModulePath];
  const limitedServer = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => limitedServer.once('listening', resolve));
  const limitedBase = `http://127.0.0.1:${limitedServer.address().port}`;
  const makeRequest = () => new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify({ endpoint: '/api/v1/youtube/search', method: 'GET', query: { q: 'Adele' } }));
    const req = http.request(`${limitedBase}/api/v1/docs/validate-request`, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': body.length } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject); req.end(body);
  });
  try {
    const statuses = await Promise.all(Array.from({ length: 21 }, makeRequest));
    assert.equal(statuses.filter((status) => status === 429).length, 1);
    assert.equal(statuses.filter((status) => status === 200).length, 20);
  } finally {
    await new Promise((resolve) => limitedServer.close(resolve));
    if (oldDocsModule) require.cache[docsModulePath] = oldDocsModule;
    else delete require.cache[docsModulePath];
    process.env.NODE_ENV = previous;
  }
});
