'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createApp } = require('../app');

function response(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function request(base, method, pathname, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const req = http.request(`${base}${pathname}`, { method, headers: {
      ...(data ? { 'content-type': 'application/json', 'content-length': data.length } : {}),
      ...headers
    } }, (res) => {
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

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` }));
  });
}

test('downloader authentication, resolution, relay security and rate limits', { concurrency: false }, async (t) => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;
  process.env.NODE_ENV = 'test';
  process.env.DFS_BOT_API_KEY = 'dfs-fixture-key';
  delete process.env.HF_TOKEN;
  const { server, base } = await listen(createApp());
  const auth = { authorization: 'Bearer dfs-fixture-key' };
  const downloader = require('../api/v1/downloaders');

  t.after(async () => {
    global.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
    for (const [key, value] of Object.entries(originalEnv)) process.env[key] = value;
    await new Promise((resolve) => server.close(resolve));
  });

  await t.test('downloader routes fail closed when the bot API key is missing', async () => {
    const previous = process.env.DFS_BOT_API_KEY;
    delete process.env.DFS_BOT_API_KEY;
    try {
      const result = await request(base, 'GET', '/api/v1/downloaders');
      assert.equal(result.status, 503);
      assert.equal(result.body.error.code, 'API_AUTH_NOT_CONFIGURED');
    } finally { process.env.DFS_BOT_API_KEY = previous; }
  });

  await t.test('downloader routes reject missing and wrong bearer keys', async () => {
    assert.equal((await request(base, 'GET', '/api/v1/downloaders')).status, 401);
    assert.equal((await request(base, 'GET', '/api/v1/downloaders', undefined, { authorization: 'Bearer incorrect' })).status, 401);
    const allowed = await request(base, 'GET', '/api/v1/downloaders', undefined, auth);
    assert.equal(allowed.status, 200);
    assert.ok(allowed.body.platforms.includes('reddit'));
  });

  await t.test('auto-reply validates requests and returns fixture inference output', async () => {
    const hf = require('../services/huggingface');
    const previous = hf.chatCompletion;
    let call;
    hf.chatCompletion = async (input) => {
      call = input;
      return { choices: [{ message: { content: 'Fixture reply.' } }], model: 'fixture-model', usage: { total_tokens: 8 } };
    };
    try {
      const invalid = await request(base, 'POST', '/api/v1/auto-reply/reply', { message: '' }, auth);
      assert.equal(invalid.status, 400);
      const result = await request(base, 'POST', '/api/v1/auto-reply/reply', {
        message: 'Latest message',
        history: [{ role: 'user', content: 'Earlier question' }, { role: 'assistant', content: 'Earlier reply' }]
      }, auth);
      assert.equal(result.status, 200);
      assert.equal(result.body.text, 'Fixture reply.');
      assert.equal(result.body.model, 'fixture-model');
      assert.equal(call.messages.at(-1).content, 'Latest message');
      assert.equal(call.messages.at(-2).role, 'assistant');
    } finally { hf.chatCompletion = previous; }
  });

  await t.test('social platforms and direct media map to expiring DFS relay paths', async () => {
    const previousFetch = global.fetch;
    global.fetch = async (_input, options = {}) => {
      if (options.headers?.Accept === '*/*') return new Response(Buffer.from('fixture media'), { headers: { 'content-type': 'video/mp4' } });
      return response({ success: true, data: { video: 'https://example.com/fixture.mp4', title: 'Fixture video' } });
    };
    const cases = [
      ['tiktok', 'https://www.tiktok.com/@sample/video/123'],
      ['instagram', 'https://www.instagram.com/reel/sample/'],
      ['facebook', 'https://www.facebook.com/watch/?v=123'],
      ['x', 'https://x.com/sample/status/123'],
      ['pinterest', 'https://www.pinterest.com/pin/123/'],
      ['reddit', 'https://www.reddit.com/r/test/comments/abc/sample/']
    ];
    try {
      let relayPath;
      for (const [platform, url] of cases) {
        const result = await request(base, 'GET', `/api/v1/downloaders/${platform}/resolve?url=${encodeURIComponent(url)}`, undefined, auth);
        assert.equal(result.status, 200, `${platform}: ${JSON.stringify(result.body)}`);
        assert.equal(result.body.platform, platform);
        assert.match(result.body.downloadUrl, /^\/api\/v1\/downloaders\/media\/[0-9a-f-]+$/i);
        assert.equal(result.body.expiresInSeconds, 120);
        if (platform === 'tiktok') relayPath = result.body.downloadUrl;
      }
      const direct = await request(base, 'GET', `/api/v1/downloaders/direct/resolve?url=${encodeURIComponent('https://example.com/file.mp4')}`, undefined, auth);
      assert.equal(direct.status, 200);
      assert.match(direct.body.downloadUrl, /^\/api\/v1\/downloaders\/media\//);
      const media = await request(base, 'GET', relayPath, undefined, auth);
      assert.equal(media.status, 200);
      assert.equal(media.headers['content-type'], 'video/mp4');
      assert.equal(media.headers['x-content-type-options'], 'nosniff');
      assert.equal(media.body, 'fixture media');
    } finally { global.fetch = previousFetch; }
  });

  await t.test('YouTube resolver routes return expiring DFS relay paths and relay fixture media', async () => {
    const previousFetch = global.fetch;
    global.fetch = async (_input, options = {}) => {
      if (String(options.headers?.Accept || '').startsWith('video/')) {
        return new Response(Buffer.from('fixture YouTube media'), { headers: { 'content-type': 'video/mp4' } });
      }
      return response({ success: true, data: { video: 'https://example.com/youtube.mp4', title: 'Fixture YouTube' } });
    };
    const url = 'https://www.youtube.com/watch?v=fixture12345';
    try {
      const resolved = await request(base, 'GET', `/api/v1/downloaders/youtube/resolve?url=${encodeURIComponent(url)}`, undefined, auth);
      assert.equal(resolved.status, 200);
      assert.match(resolved.body.downloadUrl, /^\/api\/v1\/youtube\/media\/[0-9a-f-]{36}$/i);
      assert.equal(resolved.body.expiresInSeconds, 120);
      const compatibility = await request(base, 'GET', `/api/v1/youtube/download?url=${encodeURIComponent(url)}&format=video`, undefined, auth);
      assert.equal(compatibility.status, 200);
      assert.match(compatibility.body.downloadUrl, /^\/api\/v1\/youtube\/media\//);
      const media = await request(base, 'GET', resolved.body.downloadUrl, undefined, auth);
      assert.equal(media.status, 200);
      assert.equal(media.headers['content-type'], 'video/mp4');
      assert.equal(media.body, 'fixture YouTube media');
    } finally { global.fetch = previousFetch; }
  });

  await t.test('platform and direct URL validation rejects unsupported or unsafe URLs', async () => {
    const dns = require('node:dns/promises');
    const cases = [
      ['/tiktok/resolve', 'https://evil.example/video'],
      ['/instagram/resolve', 'http://www.instagram.com/reel/abc/'],
      ['/direct/resolve', 'https://127.0.0.1/private.mp4']
    ];
    for (const [path, url] of cases) {
      const result = await request(base, 'GET', `/api/v1/downloaders${path}?url=${encodeURIComponent(url)}`, undefined, auth);
      assert.equal(result.status, 400);
    }
    const previousLookup = dns.lookup;
    dns.lookup = async (hostname, options) => hostname === 'private.fixture.test'
      ? [{ address: '127.0.0.1', family: 4 }]
      : previousLookup(hostname, options);
    try {
      const privateHostname = await request(base, 'GET', `/api/v1/downloaders/direct/resolve?url=${encodeURIComponent('https://private.fixture.test/media.mp4')}`, undefined, auth);
      assert.equal(privateHostname.status, 400);
    } finally { dns.lookup = previousLookup; }
    const unknown = await request(base, 'GET', `/api/v1/downloaders/unknown/resolve?url=${encodeURIComponent('https://example.com/video')}`, undefined, auth);
    assert.equal(unknown.status, 404);
    const invalidYoutube = await request(base, 'GET', `/api/v1/downloaders/youtube/resolve?url=${encodeURIComponent('https://evil.example/video')}`, undefined, auth);
    assert.equal(invalidYoutube.status, 400);
  });

  await t.test('expired media tokens are rejected', async () => {
    downloader.mediaTokens.set('fixture-expired-token', { mediaUrl: 'https://example.com/expired.mp4', expiresAt: Date.now() - 1 });
    try {
      const result = await request(base, 'GET', '/api/v1/downloaders/media/fixture-expired-token', undefined, auth);
      assert.equal(result.status, 404);
      assert.equal(result.body.error.code, 'MEDIA_TOKEN_EXPIRED');
    } finally { downloader.mediaTokens.delete('fixture-expired-token'); }
  });

  await t.test('media relay blocks private destinations and redirects', async () => {
    const previousFetch = global.fetch;
    const dns = require('node:dns/promises');
    const previousLookup = dns.lookup;
    dns.lookup = async (hostname, options) => hostname === 'private.fixture.test'
      ? [{ address: '127.0.0.1', family: 4 }]
      : previousLookup(hostname, options);
    downloader.mediaTokens.set('fixture-private-token', { mediaUrl: 'https://127.0.0.1/private.mp4', expiresAt: Date.now() + 60_000 });
    downloader.mediaTokens.set('fixture-redirect-token', { mediaUrl: 'https://example.com/redirect.mp4', expiresAt: Date.now() + 60_000 });
    let fetchCalls = 0;
    global.fetch = async () => {
      fetchCalls += 1;
      return new Response(null, { status: 302, headers: { location: 'https://private.fixture.test/private.mp4' } });
    };
    try {
      const privateResult = await request(base, 'GET', '/api/v1/downloaders/media/fixture-private-token', undefined, auth);
      assert.equal(privateResult.status, 502);
      const redirectResult = await request(base, 'GET', '/api/v1/downloaders/media/fixture-redirect-token', undefined, auth);
      assert.equal(redirectResult.status, 502);
      assert.equal(fetchCalls, 1);
    } finally {
      global.fetch = previousFetch;
      dns.lookup = previousLookup;
      downloader.mediaTokens.delete('fixture-private-token');
      downloader.mediaTokens.delete('fixture-redirect-token');
    }
  });

  await t.test('media relay rejects responses above 50 MB', async () => {
    const previousFetch = global.fetch;
    downloader.mediaTokens.set('fixture-large-token', { mediaUrl: 'https://example.com/large.mp4', expiresAt: Date.now() + 60_000 });
    global.fetch = async () => new Response(Buffer.from('fixture'), { headers: { 'content-type': 'video/mp4', 'content-length': String(50 * 1024 * 1024 + 1) } });
    try {
      const result = await request(base, 'GET', '/api/v1/downloaders/media/fixture-large-token', undefined, auth);
      assert.equal(result.status, 502);
      assert.equal(result.body.error.code, 'MEDIA_TOO_LARGE');
    } finally {
      global.fetch = previousFetch;
      downloader.mediaTokens.delete('fixture-large-token');
    }
  });

  await t.test('production API-wide rate limit returns 429 after 90 requests', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const limited = await listen(createApp());
    try {
      const results = await Promise.all(Array.from({ length: 91 }, () => request(limited.base, 'GET', '/api/v1/modules')));
      assert.equal(results.filter((item) => item.status === 429).length, 1);
      assert.equal(results.filter((item) => item.status === 200).length, 90);
    } finally {
      await new Promise((resolve) => limited.server.close(resolve));
      process.env.NODE_ENV = previous;
    }
  });

  await t.test('image relays and generation enforce their 30-per-minute and 5-per-hour limits', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const limited = await listen(createApp());
    try {
      const relay = await Promise.all(Array.from({ length: 31 }, () => request(limited.base, 'GET', '/api/v1/images/file/rate-limit-fixture', undefined, auth)));
      assert.equal(relay.filter((item) => item.status === 429).length, 1, JSON.stringify(relay.reduce((counts, item) => ({ ...counts, [item.status]: (counts[item.status] || 0) + 1 }), {})));
      assert.equal(relay.filter((item) => item.status === 400).length, 30, JSON.stringify(relay.reduce((counts, item) => ({ ...counts, [item.status]: (counts[item.status] || 0) + 1 }), {})));
      const generation = await Promise.all(Array.from({ length: 6 }, () => request(limited.base, 'POST', '/api/v1/images/generate', { prompt: 'fixture image' }, auth)));
      assert.equal(generation.filter((item) => item.status === 429).length, 1);
      assert.equal(generation.filter((item) => item.status === 503).length, 5);
    } finally {
      await new Promise((resolve) => limited.server.close(resolve));
      process.env.NODE_ENV = previous;
    }
  });
});
