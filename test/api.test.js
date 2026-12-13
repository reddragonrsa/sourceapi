'use strict';
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const originalFetch = global.fetch;

process.env.CORS_ORIGIN = 'https://sourceapi-lemon.vercel.app,https://*.vercel.app';
delete process.env.HF_TOKEN;
delete process.env.HUGGINGFACEHUB_API_TOKEN;
delete process.env.HF_CHAT_MODEL;
delete process.env.HF_IMAGE_ENDPOINT_URL;
delete process.env.TMDB_API_READ_ACCESS_TOKEN;
const app = require('../server');
// dotenv may populate local variables when present; these tests verify unconfigured states.
delete process.env.HF_TOKEN;
delete process.env.HUGGINGFACEHUB_API_TOKEN;
delete process.env.HF_CHAT_MODEL;
delete process.env.HF_IMAGE_ENDPOINT_URL;
delete process.env.TMDB_API_READ_ACCESS_TOKEN;

test('local API HTTP contracts', async t => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = path => originalFetch(base + path);

  await t.test('health and module registry report actual local configuration', async () => {
    const response = await get('/api/health');
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.port, 6988);
    const modules = await (await get('/api/v1/modules')).json();
    assert.equal(modules.success, true);
    assert.equal(modules.modules.some(item => item.name === 'APK'), false);
    const youtube = modules.modules.find(item => item.name === 'YouTube');
    assert.equal(youtube.status, 'inspection_only');
    assert.equal(youtube.endpoint, '/api/v1/youtube');
    assert.equal(youtube.features.mediaDownload, false);
    const downloaders = modules.modules.find(item => item.name === 'Downloaders');
    assert.equal(downloaders.features.mediaDownload, false);
    assert.equal(downloaders.verification, 'not_checked_by_registry');
    assert.equal(modules.modules.some(item => item.status === 'active'), false);
  });

  await t.test('provider-dependent APIs report missing credentials without leaking secrets', async () => {
    const ai = await get('/api/v1/ai/chat?q=hello');
    assert.equal(ai.status, 503);
    assert.equal((await ai.json()).code, 'AI_NOT_CONFIGURED');
    const movies = await get('/api/v1/movies?action=popular');
    assert.equal(movies.status, 503);
    assert.equal((await movies.json()).code, 'MOVIE_API_NOT_CONFIGURED');
    const images = await originalFetch(base + '/api/v1/images/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: 'sunset over mountains' })
    });
    assert.equal(images.status, 503);
    assert.equal((await images.json()).code, 'IMAGE_GENERATION_NOT_CONFIGURED');
  });

  await t.test('Hugging Face chat and image routes call configured providers with server-side credentials', async () => {
    process.env.HF_TOKEN = 'test-hf-token';
    process.env.HF_CHAT_MODEL = 'test/model';
    process.env.HF_IMAGE_ENDPOINT_URL = 'https://test-region.endpoints.huggingface.cloud';
    const providerCalls = [];
    global.fetch = async (input, options = {}) => {
      const url = String(input);
      providerCalls.push({ url, options });
      if (url === 'https://router.huggingface.co/v1/chat/completions') {
        return new Response(JSON.stringify({ model: 'test/model', choices: [{ message: { content: 'Hello from the mocked model.' } }], usage: { total_tokens: 7 } }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url === process.env.HF_IMAGE_ENDPOINT_URL) return new Response(Buffer.from('png-image-bytes'), { status: 200, headers: { 'content-type': 'image/png' } });
      throw new Error(`Unexpected Hugging Face URL: ${url}`);
    };
    try {
      const chat = await originalFetch(base + '/api/v1/ai/chat', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: 'Say hello.' })
      });
      const chatData = await chat.json();
      assert.equal(chat.status, 200);
      assert.equal(chatData.message, 'Hello from the mocked model.');
      assert.equal(providerCalls[0].options.headers.Authorization, 'Bearer test-hf-token');
      assert.equal(JSON.parse(providerCalls[0].options.body).model, 'test/model');

      const image = await originalFetch(base + '/api/v1/images/generate', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: 'A sunset over the sea.' })
      });
      const imageData = await image.json();
      assert.equal(image.status, 200);
      assert.match(imageData.imageData, /^data:image\/png;base64,/);
      assert.equal(providerCalls[1].options.headers.Authorization, 'Bearer test-hf-token');
      assert.equal(JSON.parse(providerCalls[1].options.body).inputs, 'A sunset over the sea.');
    } finally {
      global.fetch = originalFetch;
      delete process.env.HF_TOKEN;
      delete process.env.HF_CHAT_MODEL;
      delete process.env.HF_IMAGE_ENDPOINT_URL;
    }
  });

  await t.test('local utilities return text JSON and a real PNG QR response', async () => {
    const styled = await get('/api/v1/tools/styletext?text=Hello%20World&style=reverse');
    assert.equal(styled.status, 200);
    assert.equal((await styled.json()).output, 'dlroW olleH');
    const qr = await get('/api/v1/tools/qr?text=https%3A%2F%2Fexample.com');
    assert.equal(qr.status, 200);
    assert.match(qr.headers.get('content-type'), /image\/png/);
    assert.ok((await qr.arrayBuffer()).byteLength > 100);
  });

  await t.test('validation, JSON not-found behavior, and allowed Vercel CORS work', async () => {
    assert.equal((await get('/api/v1/anime/search?q=x')).status, 400);
    assert.equal((await get('/api/v1/images/search?q=x')).status, 400);
    assert.equal((await get('/api/v1/youtube?url=https%3A%2F%2Fexample.com')).status, 400);
    const apk = await get('/api/v1/apk/search?q=Firefox');
    assert.equal(apk.status, 404);
    assert.equal((await apk.json()).error, 'Endpoint not found');
    const missing = await get('/does-not-exist');
    assert.equal(missing.status, 404);
    assert.match(missing.headers.get('content-type'), /application\/json/);
    const cors = await originalFetch(base + '/api/health', { headers: { Origin: 'https://sourceapi-git-feature-preview.vercel.app' } });
    assert.equal(cors.headers.get('access-control-allow-origin'), 'https://sourceapi-git-feature-preview.vercel.app');
    const uploadPreflight = await originalFetch(base + '/api/v1/bot/upload', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://sourceapi-git-feature-preview.vercel.app',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type,x-file-name,x-file-mime'
      }
    });
    assert.equal(uploadPreflight.status, 204);
    assert.match(uploadPreflight.headers.get('access-control-allow-headers'), /x-file-name/i);
    assert.match(uploadPreflight.headers.get('access-control-allow-headers'), /x-file-mime/i);
  });
});
