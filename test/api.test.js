'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createApp } = require('../app');

const originalFetch = global.fetch;
const originalEnv = { ...process.env };
let server;
let base;
const failingHosts = new Set();
const upstreamStatuses = new Map();

function response(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function request(method, pathname, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const req = http.request(`${base}${pathname}`, { method, headers: {
      authorization: 'Bearer test-key-for-tests-only',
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

function upload(pathname, mimeType, bytes) {
  const boundary = 'red-dragon-test-boundary';
  const prefix = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="upload.bin"\r\nContent-Type: ${mimeType}\r\n\r\n`);
  const suffix = Buffer.from(`\r\n--${boundary}--\r\n`);
  const data = Buffer.concat([prefix, bytes, suffix]);
  return new Promise((resolve, reject) => {
    const req = http.request(`${base}${pathname}`, { method: 'POST', headers: {
      'content-type': `multipart/form-data; boundary=${boundary}`,
      'content-length': data.length,
      ...auth
    } }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) }); }
        catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.end(data);
  });
}

const auth = { authorization: 'Bearer test-key-for-tests-only' };

test.before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.AI_API_KEY = 'test-key-for-tests-only';
  process.env.DFS_BOT_API_KEY = 'test-key-for-tests-only';
  delete process.env.GOOGLE_CSE_API_KEY;
  delete process.env.GOOGLE_CSE_ID;
  delete process.env.HF_TOKEN;
  delete process.env.TMDB_API_READ_ACCESS_TOKEN;
  process.env.PORT = '6988';
  global.fetch = async (input, options = {}) => {
    const url = String(input);
    if ([...failingHosts].some((host) => url.includes(host))) return response({ error: 'fixture provider failure' }, 503);
    for (const [host, status] of upstreamStatuses) if (url.includes(host)) return response({ error: 'fixture status response' }, status);
    if (url.includes('graphql.anilist.co')) {
      const query = JSON.parse(options.body || '{}').query || '';
      if (query.includes('characters(')) return response({ data: { Media: { characters: { pageInfo: { hasNextPage: false, total: 1 }, edges: [{ role: 'MAIN', node: { id: 2, name: { full: 'Fixture character' } } }] } } } });
      if (query.includes('streamingEpisodes')) return response({ data: { Media: { id: 1, streamingEpisodes: [{ title: 'Episode 1', url: 'https://example.com/watch/1', site: 'Example' }] } } });
      if (query.includes('Media(id:')) return response({ data: { Media: { id: 1, idMal: 2, title: { romaji: 'Fixture anime' }, studios: { nodes: [] } } } });
      return response({ data: { Page: { pageInfo: { hasNextPage: false, total: 1 }, media: [{ id: 1, title: { romaji: 'Fixture anime' } }] } } });
    }
    if (url.includes('youtube.com/oembed')) return response({ title: 'Fixture YouTube title', author_name: 'Fixture channel', author_url: 'https://www.youtube.com/@fixture', thumbnail_url: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg' });
    if (url.includes('youtube.com/results')) return new Response('var ytInitialData = {"videoRenderer":{"videoId":"abcdefghijk","title":{"runs":[{"text":"Fixture YouTube search result"}]},"ownerText":{"simpleText":"Fixture channel"},"lengthText":{"simpleText":"3:12"}}};', { headers: { 'content-type': 'text/html' } });
    if (url.includes('commons.wikimedia.org')) return url.includes('meta=siteinfo') ? response({ query: { general: { sitename: 'Wikimedia Commons' } } }) : response({ query: { pages: {} } });
    if (url.includes('ws75.aptoide.com')) return response({ info: { status: 'OK' }, datalist: { list: [{ id: 'fixture-app', name: 'Fixture App', package: 'com.example.fixture', developer: { name: 'Fixture Dev' }, file: { vername: '1.2.3', filesize: 1234, malware: { rank: 'TRUSTED' }, path: 'https://downloads.example.test/fixture.apk' }, stats: { rating: { avg: 4.5 }, downloads: 2000 }, icon: 'https://cdn.example.test/icon.png' }] } });
    if (url.includes('api.themoviedb.org')) return response({ images: {}, change_keys: [] });
    throw new Error(`Unexpected upstream URL in test: ${url}`);
  };
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  global.fetch = originalFetch;
  for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
  for (const [key, value] of Object.entries(originalEnv)) process.env[key] = value;
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('server health and module status expose truthful states', async () => {
  const health = await request('GET', '/api');
  assert.equal(health.status, 200);
  assert.equal(health.body.port, 6988);
  const result = await request('GET', '/api/v1/modules');
  assert.equal(result.status, 200);
  assert.equal(result.body.modules.find((m) => m.name === 'AI').status, 'requires_config');
  assert.equal(result.body.modules.find((m) => m.name === 'Anime').status, 'configured_unverified');
  assert.equal(result.body.modules.find((m) => m.name === 'YouTube').status, 'configured_unverified');
  assert.equal(result.body.modules.find((m) => m.name === 'APK').status, 'configured_unverified');
  const dashboard = await request('GET', '/premium/api/dashboard');
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.body.modules.find((m) => m.name === 'Anime').status, 'configured_unverified');
  assert.equal(JSON.stringify(dashboard.body).includes('test-key-for-tests-only'), false);
  const premiumPage = await request('GET', '/premium/');
  assert.equal(premiumPage.status, 200);
  assert.match(premiumPage.headers['content-type'], /text\/html/);
});

test('provider readiness probes reject HTTP 2xx error payloads', async () => {
  const modules = require('../api/v1/modules');
  const previousFetch = global.fetch;
  global.fetch = async () => response({ errors: [{ message: 'GraphQL validation error' }] });
  try {
    const validAniListPayload = (body) => !body?.errors?.length && Array.isArray(body?.data?.Page?.media);
    assert.equal(await modules.probe('https://graphql.anilist.co', {}, validAniListPayload), false);
  } finally { global.fetch = previousFetch; }
});

test('inference endpoints require the configured backend API key', async () => {
  const result = await request('POST', '/api/v1/ai/chat', { message: 'hello' }, { authorization: '' });
  assert.equal(result.status, 401);
  assert.equal(result.body.error.code, 'UNAUTHORIZED');
});

test('protected API routes fail closed if the backend authentication key is missing', async () => {
  const previous = process.env.DFS_BOT_API_KEY;
  delete process.env.DFS_BOT_API_KEY;
  try {
    const result = await request('GET', '/api/v1/anime/popular');
    assert.equal(result.status, 503);
    assert.equal(result.body.error.code, 'API_AUTH_NOT_CONFIGURED');
  } finally { process.env.DFS_BOT_API_KEY = previous; }
});

test('existing YouTube inspection route remains mounted and validates URLs', async () => {
  const invalid = await request('GET', '/api/v1/youtube/inspect?url=https%3A%2F%2Fexample.com%2F');
  assert.equal(invalid.status, 400);
  const inspected = await request('GET', '/api/v1/youtube/inspect?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabcdefghijk');
  assert.equal(inspected.status, 200);
  assert.equal(inspected.body.metadata.available, true);
  assert.equal(inspected.body.title, 'Fixture YouTube title');
  const search = await request('GET', '/api/v1/youtube/search?q=fixture%20artist');
  assert.equal(search.status, 200);
  assert.equal(search.body.results[0].videoId, 'abcdefghijk');
});

test('AI input validation and missing Hugging Face configuration are distinct', async () => {
  const invalid = await request('POST', '/api/v1/ai/chat', { message: '' }, auth);
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'INVALID_INPUT');
  const badLabels = await request('POST', '/api/v1/ai/tasks', { task: 'classify', input: 'A sample', labels: ['one', ' one '] }, auth);
  assert.equal(badLabels.status, 400);
  const badEmbeddings = await request('POST', '/api/v1/ai/embeddings', { inputs: [], inputType: 'passage' }, auth);
  assert.equal(badEmbeddings.status, 400);
  const noToken = await request('POST', '/api/v1/ai/chat', { message: 'hello' }, auth);
  assert.equal(noToken.status, 503);
  assert.equal(noToken.body.error.code, 'AI_NOT_CONFIGURED');
});

test('AI and text inference handlers return explicit fixture responses without live provider calls', async () => {
  const hf = require('../services/huggingface');
  const previous = { chatCompletion: hf.chatCompletion, createEmbeddings: hf.createEmbeddings, generateImage: hf.generateImage, token: process.env.HF_TOKEN };
  process.env.HF_TOKEN = 'fixture-only-token';
  hf.chatCompletion = async ({ messages }) => {
    const instruction = messages.find((turn) => turn.role === 'system')?.content || '';
    const content = instruction.includes('Classify using only') || instruction.includes('Allowed labels')
      ? '{"label":"positive","reason":"Fixture classification."}'
      : 'Fixture inference output.';
    return { choices: [{ message: { content } }], model: 'fixture-model', usage: { total_tokens: 4 } };
  };
  hf.createEmbeddings = async (inputs) => inputs.map(() => [0.1, 0.2]);
  hf.generateImage = async () => new Blob([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' });
  try {
    const chat = await request('POST', '/api/v1/ai/chat', { message: 'Hello' }, auth);
    assert.equal(chat.status, 200);
    assert.equal(chat.body.text, 'Fixture inference output.');

    const task = await request('POST', '/api/v1/ai/tasks', { task: 'classify', input: 'Great!', labels: ['positive', 'negative'] }, auth);
    assert.equal(task.status, 200);
    assert.equal(task.body.classification.label, 'positive');

    const embeddings = await request('POST', '/api/v1/ai/embeddings', { inputs: ['DFS API'], inputType: 'query' }, auth);
    assert.equal(embeddings.status, 200);
    assert.deepEqual(embeddings.body.embeddings, [[0.1, 0.2]]);

    const image = await request('POST', '/api/v1/ai/image', { prompt: 'A red dragon.' }, auth);
    assert.equal(image.status, 200);
    assert.match(image.headers['content-type'], /image\/png/);

    const vision = await upload('/api/v1/ai/vision', 'image/png', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    assert.equal(vision.status, 200);
    assert.equal(vision.body.text, 'Fixture inference output.');

    for (const [path, body] of [
      ['/api/v1/tools/summarize', { text: 'Summarize this.' }],
      ['/api/v1/tools/translate', { text: 'Hello', targetLanguage: 'isiXhosa' }],
      ['/api/v1/tools/rewrite', { text: 'Rewrite this.', style: 'concise' }],
      ['/api/v1/tools/grammar', { text: 'She go.' }]
    ]) assert.equal((await request('POST', path, body, auth)).status, 200, path);

    const classified = await request('POST', '/api/v1/tools/classify', { text: 'Great!', labels: ['positive', 'negative'] }, auth);
    assert.equal(classified.status, 200);
    assert.equal(classified.body.classification.label, 'positive');
  } finally {
    hf.chatCompletion = previous.chatCompletion;
    hf.createEmbeddings = previous.createEmbeddings;
    hf.generateImage = previous.generateImage;
    if (previous.token === undefined) delete process.env.HF_TOKEN;
    else process.env.HF_TOKEN = previous.token;
  }
});

test('text utilities work and enforce input validation', async () => {
  const stats = await request('POST', '/api/v1/tools/stats', { text: 'RedDragon RSA has two API endpoints.' }, auth);
  assert.equal(stats.status, 200);
  assert.equal(stats.body.words, 6);
  const extracted = await request('POST', '/api/v1/tools/extract', { text: 'Visit https://example.com', kind: 'urls' }, auth);
  assert.deepEqual(extracted.body.results, ['https://example.com']);
  const missingTarget = await request('POST', '/api/v1/tools/translate', { text: 'Hello' }, auth);
  assert.equal(missingTarget.status, 400);
  const badLabels = await request('POST', '/api/v1/tools/classify', { text: 'Hello', labels: ['same', ' same '] }, auth);
  assert.equal(badLabels.status, 400);
});

test('Commons image search validates queries and returns sourced data', async () => {
  const invalid = await request('GET', '/api/v1/images/search?q=x&source=commons');
  assert.equal(invalid.status, 400);
  const result = await request('GET', '/api/v1/images/search?q=red%20dragon&source=commons');
  assert.equal(result.status, 200);
  assert.equal(result.body.source, 'Wikimedia Commons');
  assert.equal(result.body.attributionRequired, true);
  const legacy = await request('GET', '/api/v1/image/search?q=red%20dragon&source=commons');
  assert.equal(legacy.status, 200);
  assert.equal(legacy.body.source, 'Wikimedia Commons');
  const invalidId = await request('GET', '/api/v1/images/not-a-page-id');
  assert.equal(invalidId.status, 400);
  const missingImage = await request('GET', '/api/v1/images/123456789');
  assert.equal(missingImage.status, 404);
});

test('Google image search fails with a clear missing-CSE status and does not switch sources', async () => {
  const result = await request('GET', '/api/v1/images/search?q=red%20dragon', undefined, auth);
  assert.equal(result.status, 503);
  assert.equal(result.body.error.code, 'GOOGLE_IMAGE_NOT_CONFIGURED');
});

test('AniList anime search and detail subroutes return provider data and reject invalid IDs', async () => {
  const result = await request('GET', '/api/v1/anime/search?q=naruto');
  assert.equal(result.status, 200);
  assert.equal(result.body.provider, 'AniList');
  assert.equal(result.body.results[0].title.romaji, 'Fixture anime');
  const popular = await request('GET', '/api/v1/anime/popular?limit=1');
  assert.equal(popular.status, 200);
  const trending = await request('GET', '/api/v1/anime/trending?limit=1');
  assert.equal(trending.status, 200);
  const details = await request('GET', '/api/v1/anime/1');
  assert.equal(details.status, 200);
  const characters = await request('GET', '/api/v1/anime/1/characters');
  assert.equal(characters.body.results[0].character.name.full, 'Fixture character');
  const episodes = await request('GET', '/api/v1/anime/1/episodes');
  assert.equal(episodes.body.results[0].title, 'Episode 1');
  const badId = await request('GET', '/api/v1/anime/nope');
  assert.equal(badId.status, 400);
});

test('TMDB Movie Box keeps missing-key behavior and validates request parameters', async () => {
  const missing = await request('GET', '/api/v1/movies?q=matrix');
  assert.equal(missing.status, 503);
  process.env.TMDB_API_READ_ACCESS_TOKEN = 'test-tmdb-token';
  const invalid = await request('GET', '/api/v1/movies?q=x');
  assert.equal(invalid.status, 400);
  const popular = await request('GET', '/api/v1/movies?action=popular&type=tv');
  assert.equal(popular.status, 200);
  assert.equal(popular.body.source, 'TMDB');
  upstreamStatuses.set('api.themoviedb.org', 404);
  const missingMovie = await request('GET', '/api/v1/movies?id=999999');
  assert.equal(missingMovie.status, 404);
  upstreamStatuses.delete('api.themoviedb.org');
  const trending = await request('GET', '/api/v1/movies?action=trending&type=all&period=day');
  assert.equal(trending.status, 200);
  assert.match(trending.body.ranking, /not verified view counts/);
  const tvDetails = await request('GET', '/api/v1/movies?id=123&type=tv');
  assert.equal(tvDetails.status, 200);
  assert.ok(tvDetails.body.series);
});

test('Aptoide APK search route validates inputs and returns provider-shaped results', async () => {
  const invalid = await request('GET', '/api/v1/apk/search?q=x');
  assert.equal(invalid.status, 400);
  const result = await request('GET', '/api/v1/apk/search?q=fixture%20app&limit=2');
  assert.equal(result.status, 200);
  assert.equal(result.body.source, 'Aptoide');
  assert.equal(result.body.results[0].packageName, 'com.example.fixture');
});

test('vision upload and image generation require auth and validate requests', async () => {
  const noAuth = await request('POST', '/api/v1/images/generate', { prompt: 'test' }, { authorization: '' });
  assert.equal(noAuth.status, 401);
  const noToken = await request('POST', '/api/v1/images/generate', { prompt: 'test' }, auth);
  assert.equal(noToken.status, 503);
  assert.equal(noToken.body.error.code, 'AI_NOT_CONFIGURED');
  const noImage = await request('POST', '/api/v1/ai/vision', {}, auth);
  assert.equal(noImage.status, 400);
  const unsupported = await upload('/api/v1/ai/vision', 'text/plain', Buffer.from('not an image'));
  assert.equal(unsupported.status, 415);
  assert.equal(unsupported.body.error.code, 'UNSUPPORTED_IMAGE');
  const spoofed = await upload('/api/v1/ai/vision', 'image/png', Buffer.from('not a png'));
  assert.equal(spoofed.status, 415);
  assert.equal(spoofed.body.error.code, 'INVALID_IMAGE');
});

test('upstream provider failures return safe, non-secret errors', async () => {
  failingHosts.add('graphql.anilist.co');
  const animeFailure = await request('GET', '/api/v1/anime/search?q=naruto');
  assert.equal(animeFailure.status, 502);
  assert.equal(animeFailure.body.error.code, 'ANIME_PROVIDER_ERROR');
  failingHosts.delete('graphql.anilist.co');

  failingHosts.add('commons.wikimedia.org');
  const imageFailure = await request('GET', '/api/v1/images/search?q=dragon&source=commons');
  assert.equal(imageFailure.status, 502);
  assert.equal(imageFailure.body.error.code, 'IMAGE_SEARCH_FAILED');
  failingHosts.delete('commons.wikimedia.org');

  process.env.TMDB_API_READ_ACCESS_TOKEN = 'test-tmdb-token';
  failingHosts.add('api.themoviedb.org');
  const movieFailure = await request('GET', '/api/v1/movies?action=popular');
  assert.equal(movieFailure.status, 503);
  assert.equal(movieFailure.body.error, 'The movie provider could not complete the request.');
  failingHosts.delete('api.themoviedb.org');

  const { mapProviderError } = require('../services/huggingface');
  assert.equal(mapProviderError({ status: 429 }).status, 429);
  assert.equal(mapProviderError({ status: 402 }).code, 'HF_CREDITS_REQUIRED');
});
