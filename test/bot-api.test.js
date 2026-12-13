'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');

process.env.DFS_BOT_API_TOKEN = 'unit-test-secret';
for (const key of ['GOOGLE_CSE_API_KEY', 'GOOGLE_CSE_ID', 'YOUTUBE_DATA_API_KEY', 'REST_COUNTRIES_API_KEY', 'SOUNDCLOUD_CLIENT_ID', 'SOUNDCLOUD_CLIENT_SECRET', 'JAMENDO_CLIENT_ID', 'SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET', 'APPLE_MUSIC_DEVELOPER_TOKEN']) delete process.env[key];
const app = require('../server');
const originalFetch = global.fetch;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

test('authenticated bot provider HTTP contracts', async t => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    global.fetch = originalFetch;
    return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, options = {}) => originalFetch(base + path, options);
  const auth = { authorization: 'Bearer unit-test-secret' };

  await t.test('protects the bot API and reports absent provider credentials', async () => {
    const unauthorized = await call('/api/v1/bot/weather?place=Durban');
    assert.equal(unauthorized.status, 401);
    const google = await call('/api/v1/bot/images/search?q=mountains', { headers: auth });
    assert.equal(google.status, 503);
    assert.equal((await google.json()).code, 'GOOGLE_IMAGE_SEARCH_NOT_CONFIGURED');
    const youtube = await call('/api/v1/bot/youtube/search?q=music', { headers: auth });
    assert.equal(youtube.status, 503);
    assert.equal((await youtube.json()).code, 'YOUTUBE_API_NOT_CONFIGURED');
    const country = await call('/api/v1/bot/country?q=South%20Africa', { headers: auth });
    assert.equal(country.status, 503);
    assert.equal((await country.json()).code, 'COUNTRY_API_NOT_CONFIGURED');
  });

  await t.test('uses Google CSE and YouTube Data API when their credentials are configured', async () => {
    process.env.GOOGLE_CSE_API_KEY = 'test-cse-key';
    process.env.GOOGLE_CSE_ID = 'test-cse-id';
    process.env.YOUTUBE_DATA_API_KEY = 'test-youtube-key';
    global.fetch = async input => {
      const url = String(input);
      if (url.startsWith('https://customsearch.googleapis.com/')) return json({ items: [{ title: 'A mountain', link: 'https://images.test/mountain.jpg', displayLink: 'example.test', mime: 'image/jpeg', image: { thumbnailLink: 'https://images.test/thumb.jpg', contextLink: 'https://example.test/page', width: 800, height: 600 } }] });
      if (url.startsWith('https://www.googleapis.com/youtube/v3/search')) return json({ items: [{ id: { videoId: 'abcdefghijk' }, snippet: { title: 'Test video', channelTitle: 'Test channel', publishedAt: '2026-01-01T00:00:00Z', thumbnails: { high: { url: 'https://img.youtube.test/high.jpg' } } } }] });
      throw new Error(`Unexpected provider URL: ${url}`);
    };
    try {
      const images = await call('/api/v1/bot/images/search?q=mountains&count=1', { headers: auth });
      const imageData = await images.json();
      assert.equal(images.status, 200);
      assert.equal(imageData.results[0].imageUrl, 'https://images.test/mountain.jpg');
      const videos = await call('/api/v1/bot/youtube/search?q=test%20video', { headers: auth });
      const videoData = await videos.json();
      assert.equal(videos.status, 200);
      assert.equal(videoData.results[0].videoId, 'abcdefghijk');
    } finally {
      delete process.env.GOOGLE_CSE_API_KEY;
      delete process.env.GOOGLE_CSE_ID;
      delete process.env.YOUTUBE_DATA_API_KEY;
    }
  });

  await t.test('routes public weather lookup through Open-Meteo and normalizes the response', async () => {
    const urls = [];
    global.fetch = async input => {
      const url = String(input);
      urls.push(url);
      if (url.includes('geocoding-api.open-meteo.com')) return json({ results: [{ name: 'Durban', country: 'South Africa', latitude: -29.85, longitude: 31.02 }] });
      if (url.includes('api.open-meteo.com/v1/forecast')) return json({ current: { temperature_2m: 22, weather_code: 1 }, daily: { temperature_2m_max: [25], temperature_2m_min: [19] } });
      throw new Error(`Unexpected provider URL: ${url}`);
    };
    const response = await call('/api/v1/bot/weather?place=Durban', { headers: auth });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.location.name, 'Durban');
    assert.equal(data.current.temperature_2m, 22);
    assert.equal(urls.length, 2);
  });

  await t.test('normalizes country, Bible, clip, and speech provider responses', async () => {
    process.env.REST_COUNTRIES_API_KEY = 'test-rest-countries-key';
    global.fetch = async (input, options = {}) => {
      const url = String(input);
      if (url.startsWith('https://api.restcountries.com/countries/v5/name?')) {
        assert.equal(options.headers.Authorization, 'Bearer test-rest-countries-key');
        assert.match(url, /response_fields=/);
        return json({ data: { objects: [{ names: { common: 'South Africa', official: 'Republic of South Africa' }, capitals: [{ name: 'Pretoria' }], region: 'Africa', population: 60, currencies: { ZAR: { name: 'South African rand', symbol: 'R' } }, languages: [{ name: 'English' }], flag: { url_png: 'https://flags.test/za.png' }, codes: { alpha_2: 'ZA' } }] } });
      }
      if (url.startsWith('https://bible-api.com/')) return json({ reference: 'John 3:16', verses: [{ chapter: 3, verse: 16, text: 'For God so loved the world.' }] });
      if (url.startsWith('https://api-abztech.apps.mistral.run/search/vlipsy')) return json({ results: [{ title: 'Reaction clip', media: { video_hd: 'https://cdn.test/reaction.mp4' } }] });
      if (url.startsWith('https://ab-text-voice.abrahamdw882.workers.dev/')) return json({ url: 'https://audio.test/speech.mp3' });
      throw new Error(`Unexpected provider URL: ${url}`);
    };
    const countryResponse = await call('/api/v1/bot/country?q=South%20Africa', { headers: auth });
    const country = await countryResponse.json();
    assert.equal(countryResponse.status, 200);
    assert.equal(country.country.name, 'South Africa');
    assert.equal(country.country.capital[0], 'Pretoria');
    assert.equal(country.country.languages[0], 'English');
    assert.equal(country.country.code, 'ZA');
    const bible = await (await call('/api/v1/bot/bible?reference=John%203%3A16', { headers: auth })).json();
    assert.equal(bible.verses[0].verse, 16);
    const clip = await (await call('/api/v1/bot/clip?q=funny%20reaction', { headers: auth })).json();
    assert.equal(clip.results[0].title, 'Reaction clip');
    const speech = await (await call('/api/v1/bot/tts?text=hello&voice=jane', { headers: auth })).json();
    assert.equal(speech.audioUrl, 'https://audio.test/speech.mp3');
    delete process.env.REST_COUNTRIES_API_KEY;
  });

  await t.test('returns anime image data and uploads through Catbox', async () => {
    global.fetch = async input => {
      const url = String(input);
      if (url.startsWith('https://api-abztech.apps.mistral.run/images/anime')) return new Response(Buffer.from('jpeg-bytes'), { status: 200, headers: { 'content-type': 'image/jpeg' } });
      if (url === 'https://catbox.moe/user/api.php') return new Response('https://files.catbox.moe/test.bin', { status: 200 });
      throw new Error(`Unexpected provider URL: ${url}`);
    };
    const waifu = await (await call('/api/v1/bot/waifu', { headers: auth })).json();
    assert.match(waifu.imageData, /^data:image\/jpeg;base64,/);
    const upload = await call('/api/v1/bot/upload', { method: 'POST', headers: { ...auth, 'content-type': 'application/octet-stream', 'x-file-name': 'test.bin', 'x-file-mime': 'application/octet-stream' }, body: Buffer.from('upload-bytes') });
    assert.equal(upload.status, 200);
    assert.equal((await upload.json()).url, 'https://files.catbox.moe/test.bin');
  });

  await t.test('returns metadata and a short-lived opaque stream token for Audius', async () => {
    global.fetch = async input => {
      const url = String(input);
      if (url.startsWith('https://api.audius.co/v1/tracks/search')) return json({ data: [{ id: 'track-1', title: 'Test Track', user: { name: 'Artist' }, duration: 42, slug: 'artist/test-track' }] });
      if (url === 'https://api.audius.co/v1/tracks/track-1/stream') return new Response(null, { status: 302, headers: { location: 'https://creatornode.audius.co/stream' } });
      if (url === 'https://creatornode.audius.co/stream') return new Response(null, { status: 307, headers: { location: 'https://validator.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/audio.mp3' } });
      if (url === 'https://validator.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/audio.mp3') return new Response(Buffer.from('audio-bytes'), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
      throw new Error(`Unexpected provider URL: ${url}`);
    };
    const search = await call('/api/v1/bot/music/search?q=test%20track&provider=audius', { headers: auth });
    const data = await search.json();
    assert.equal(search.status, 200);
    assert.equal(data.items[0].title, 'Test Track');
    assert.match(data.items[0].mediaToken, /^[a-f0-9]{36}$/);
    assert.equal('audioUrl' in data.items[0], false);
    const stream = await call(`/api/v1/bot/music/stream?token=${data.items[0].mediaToken}`, { headers: auth });
    assert.equal(stream.status, 200);
    assert.match(stream.headers.get('content-type'), /audio\/mpeg/);
    assert.equal(Buffer.from(await stream.arrayBuffer()).toString(), 'audio-bytes');
  });

  await t.test('inspection recognizes all seven requested platforms without claiming downloads', async () => {
    global.fetch = async input => {
      if (String(input).startsWith('https://www.youtube.com/oembed')) return json({ title: 'Metadata video', author_name: 'Channel', author_url: 'https://www.youtube.com/@channel', thumbnail_url: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg' });
      throw new Error(`Unexpected provider URL: ${input}`);
    };
    const urls = [
      ['youtube', 'https://youtu.be/abcdefghijk'],
      ['tiktok', 'https://www.tiktok.com/@user/video/123456'],
      ['instagram', 'https://www.instagram.com/p/abc123/'],
      ['facebook', 'https://www.facebook.com/watch/?v=123'],
      ['x', 'https://x.com/user/status/123'],
      ['pinterest', 'https://www.pinterest.com/pin/123'],
      ['reddit', 'https://www.reddit.com/r/test/comments/abc/title/']
    ];
    for (const [platform, url] of urls) {
      const response = await call(`/api/v1/download/inspect?url=${encodeURIComponent(url)}`);
      const data = await response.json();
      assert.equal(response.status, 200, platform);
      assert.equal(data.platform, platform);
      assert.equal(data.mediaDownload.available, false, platform);
    }
    const invalid = await call('/api/v1/download/inspect?url=https%3A%2F%2Fexample.com%2Ffile.mp4');
    assert.equal(invalid.status, 400);
  });
});
