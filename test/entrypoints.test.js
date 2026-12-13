'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const nodeApp = require('../server');
const serverlessApp = require('../api');

function listen(app) {
  const server = app.listen(0, '127.0.0.1');
  return new Promise((resolve, reject) => {
    server.once('listening', () => resolve(server));
    server.once('error', reject);
  });
}

test('Node and serverless entry points export the same Express app without binding on import', () => {
  assert.equal(typeof nodeApp, 'function');
  assert.strictEqual(serverlessApp, nodeApp);
});

test('serverless entry point serves the actual API health and docs routes', async (t) => {
  const server = await listen(serverlessApp);
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));

  const origin = `http://127.0.0.1:${server.address().port}`;
  const healthResponse = await fetch(`${origin}/api`);
  assert.equal(healthResponse.status, 200);
  const health = await healthResponse.json();
  assert.equal(health.version, '1.1.0');
  assert.ok(health.endpoints.includes('/api/v1/auto-reply'));
  assert.ok(health.endpoints.includes('/api/v1/downloaders'));

  const docsResponse = await fetch(`${origin}/api/v1/docs/endpoints`);
  assert.equal(docsResponse.status, 200);
  const docs = await docsResponse.json();
  assert.ok(Array.isArray(docs.endpoints));
  assert.ok(docs.endpoints.some((endpoint) => endpoint.path === '/api/v1/ai/chat'));
});
