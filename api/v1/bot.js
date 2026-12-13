'use strict';

const crypto = require('node:crypto');
const express = require('express');
const { rateLimit } = require('express-rate-limit');

const router = express.Router();
const audioTokens = new Map();
const TOKEN_TTL_MS = 10 * 60 * 1000;
const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

router.use(rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false }));
router.use((req, res, next) => {
  const expected = process.env.DFS_BOT_API_TOKEN;
  if (!expected) return res.status(503).json({ success: false, code: 'BOT_API_NOT_CONFIGURED', error: 'Set DFS_BOT_API_TOKEN on the DFS API and bot servers.' });
  const supplied = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (!supplied || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ success: false, code: 'BOT_API_UNAUTHORIZED', error: 'Invalid bot API credentials.' });
  }
  next();
});

function validQuery(value, min = 2, max = 160) {
  const text = String(value || '').trim();
  return text.length >= min && text.length <= max ? text : null;
}

function issueAudioToken(entry) {
  const now = Date.now();
  for (const [token, value] of audioTokens) if (value.expiresAt <= now) audioTokens.delete(token);
  while (audioTokens.size >= 2000) audioTokens.delete(audioTokens.keys().next().value);
  const token = crypto.randomBytes(18).toString('hex');
  audioTokens.set(token, { ...entry, expiresAt: now + TOKEN_TTL_MS });
  return token;
}

async function requestJson(url, options = {}, timeoutMs = 15_000) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error('Provider request failed');
    error.status = response.status;
    throw error;
  }
  return { response, data };
}

function cleanText(value, max = 240) {
  return String(value || '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
}

function absoluteUrl(value, fallbackHost) {
  const raw = String(value || '').trim();
  if (/^https:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/') && fallbackHost) return `https://${fallbackHost}${raw}`;
  return null;
}

// Google Custom Search JSON API image search. This provider is scheduled to
// retire on 2027-01-01 and only works for previously entitled API projects.
router.get('/images/search', async (req, res) => {
  const q = validQuery(req.query.q, 2, 120);
  const requestedCount = Number(req.query.count);
  const count = Number.isFinite(requestedCount) ? Math.min(10, Math.max(1, Math.trunc(requestedCount))) : 5;
  if (!q) return res.status(400).json({ success: false, error: 'Search query must be 2–120 characters.' });
  const key = process.env.GOOGLE_CSE_API_KEY;
  const cx = process.env.GOOGLE_CSE_ID;
  if (!key || !cx) return res.status(503).json({ success: false, code: 'GOOGLE_IMAGE_SEARCH_NOT_CONFIGURED', error: 'Google Custom Search image search requires an existing eligible API project, GOOGLE_CSE_API_KEY, and GOOGLE_CSE_ID. Google closes the API on 2027-01-01.' });
  try {
    const params = new URLSearchParams({ key, cx, q, searchType: 'image', num: String(count), safe: 'active' });
    const { data } = await requestJson(`https://customsearch.googleapis.com/customsearch/v1?${params}`, {}, 20_000);
    const results = (Array.isArray(data.items) ? data.items : []).map(item => ({
      title: cleanText(item.title, 180),
      imageUrl: absoluteUrl(item.link),
      thumbnailUrl: absoluteUrl(item.image?.thumbnailLink),
      sourceUrl: absoluteUrl(item.image?.contextLink),
      displayLink: cleanText(item.displayLink, 120),
      mime: cleanText(item.mime, 80),
      width: Number(item.image?.width) || null,
      height: Number(item.image?.height) || null
    })).filter(item => item.imageUrl && item.thumbnailUrl && item.sourceUrl);
    return res.json({ success: true, source: 'Google Custom Search JSON API', expiresAt: '2027-01-01', results });
  } catch (error) {
    console.error('Google CSE image search failed:', error.status || error.name || 'request error');
    return res.status(502).json({ success: false, code: 'GOOGLE_IMAGE_SEARCH_FAILED', error: 'Google image search is unavailable for this API project.', providerStatus: error.status || null });
  }
});

router.get('/youtube/search', async (req, res) => {
  const q = validQuery(req.query.q, 1, 200);
  if (!q) return res.status(400).json({ success: false, error: 'Search query must be 1–200 characters.' });
  const key = process.env.YOUTUBE_DATA_API_KEY;
  if (!key) return res.status(503).json({ success: false, code: 'YOUTUBE_API_NOT_CONFIGURED', error: 'Set YOUTUBE_DATA_API_KEY on the DFS API server. This endpoint returns metadata only; it does not download media.' });
  try {
    const params = new URLSearchParams({ key, part: 'snippet', type: 'video', maxResults: '5', q, safeSearch: 'strict' });
    const { data } = await requestJson(`https://www.googleapis.com/youtube/v3/search?${params}`, {}, 20_000);
    const results = (Array.isArray(data.items) ? data.items : []).map(item => {
      const id = item.id?.videoId;
      if (!id) return null;
      const snippet = item.snippet || {};
      return { videoId: id, url: `https://www.youtube.com/watch?v=${id}`, title: cleanText(snippet.title, 180), author: { name: cleanText(snippet.channelTitle, 120) }, thumbnail: absoluteUrl(snippet.thumbnails?.high?.url || snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url), publishedAt: snippet.publishedAt || null };
    }).filter(Boolean);
    return res.json({ success: true, source: 'YouTube Data API v3', results, mediaDownload: { available: false, message: 'YouTube Data API provides metadata, not arbitrary media downloads.' } });
  } catch (error) {
    console.error('YouTube Data API search failed:', error.status || error.name || 'request error');
    return res.status(502).json({ success: false, code: 'YOUTUBE_API_FAILED', error: 'YouTube search is temporarily unavailable.', providerStatus: error.status || null });
  }
});

router.get('/weather', async (req, res) => {
  const place = validQuery(req.query.place, 1, 120);
  if (!place) return res.status(400).json({ success: false, error: 'Provide a city or place name.' });
  try {
    const geoParams = new URLSearchParams({ name: place, count: '1', language: 'en', format: 'json' });
    const { data: geo } = await requestJson(`https://geocoding-api.open-meteo.com/v1/search?${geoParams}`);
    const location = geo.results?.[0];
    if (!location) return res.status(404).json({ success: false, error: 'Location not found.' });
    const forecastParams = new URLSearchParams({
      latitude: String(location.latitude), longitude: String(location.longitude),
      current: 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation',
      daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max', forecast_days: '1', timezone: 'auto'
    });
    const { data } = await requestJson(`https://api.open-meteo.com/v1/forecast?${forecastParams}`);
    return res.json({ success: true, location: { name: location.name, admin1: location.admin1, country: location.country }, current: data.current || null, daily: data.daily || null, source: 'Open-Meteo' });
  } catch (error) {
    console.error('Weather provider failed:', error.status || error.name || 'request error');
    return res.status(502).json({ success: false, error: 'Weather service is temporarily unavailable.' });
  }
});

router.get('/country', async (req, res) => {
  const query = validQuery(req.query.q, 1, 120);
  if (!query) return res.status(400).json({ success: false, error: 'Provide a country name.' });
  const key = process.env.REST_COUNTRIES_API_KEY;
  if (!key) return res.status(503).json({ success: false, code: 'COUNTRY_API_NOT_CONFIGURED', error: 'Set REST_COUNTRIES_API_KEY on the DFS API server.' });
  try {
    const params = new URLSearchParams({
      q: query,
      limit: '1',
      response_fields: 'names.common,names.official,capitals,region,subregion,population,currencies,languages,flag.url_png,flag.url_svg,flag.emoji,codes.alpha_2'
    });
    const { data: payload } = await requestJson(`https://api.restcountries.com/countries/v5/name?${params}`, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }
    });
    const country = payload?.data?.objects?.[0];
    if (!country) return res.status(404).json({ success: false, error: 'Country not found.' });
    const languages = Array.isArray(country.languages) ? country.languages.map(language => language.english_name || language.name || language.native_name).filter(Boolean) : [];
    return res.json({ success: true, country: {
      name: country.names?.common,
      officialName: country.names?.official,
      capital: (country.capitals || []).map(capital => typeof capital === 'string' ? capital : capital?.name).filter(Boolean),
      region: country.region,
      subregion: country.subregion,
      population: country.population,
      currencies: country.currencies || {},
      languages,
      flag: country.flag?.url_png || country.flag?.url_svg || country.flag?.emoji || null,
      code: country.codes?.alpha_2
    }, source: 'REST Countries v5' });
  } catch (error) {
    if (error.status === 404) return res.status(404).json({ success: false, error: 'Country not found.' });
    console.error('Country provider failed:', error.status || error.name || 'request error');
    return res.status(502).json({ success: false, error: 'Country service is temporarily unavailable.' });
  }
});

router.get('/bible', async (req, res) => {
  const reference = validQuery(req.query.reference, 1, 120);
  if (!reference) return res.status(400).json({ success: false, error: 'Provide a Bible reference.' });
  try {
    const params = new URLSearchParams({ translation: 'kjv' });
    const { data } = await requestJson(`https://bible-api.com/${encodeURIComponent(reference)}?${params}`);
    if (!Array.isArray(data.verses) || !data.verses.length) return res.status(404).json({ success: false, error: data.error || 'No verse was returned.' });
    return res.json({ success: true, reference: data.reference || reference, verses: data.verses.map(verse => ({ chapter: verse.chapter, verse: verse.verse, text: String(verse.text || '').trim() })), source: 'bible-api.com', translation: 'kjv' });
  } catch (error) {
    if (error.status === 404) return res.status(404).json({ success: false, error: 'Bible reference not found.' });
    console.error('Bible provider failed:', error.status || error.name || 'request error');
    return res.status(502).json({ success: false, error: 'Bible service is temporarily unavailable.' });
  }
});

router.get('/clip', async (req, res) => {
  const q = validQuery(req.query.q, 1, 160);
  if (!q) return res.status(400).json({ success: false, error: 'Provide search words.' });
  try {
    const params = new URLSearchParams({ q });
    const { data } = await requestJson(`https://api-abztech.apps.mistral.run/search/vlipsy?${params}`, { headers: { Accept: 'application/json', 'User-Agent': 'DFS-API/1.0' } }, 25_000);
    const results = Array.isArray(data.results) ? data.results.slice(0, 10) : [];
    return res.json({ success: true, results, source: 'ABZTECH clip search' });
  } catch (error) {
    console.error('Clip provider failed:', error.status || error.name || 'request error');
    return res.status(502).json({ success: false, error: 'Clip search is temporarily unavailable.' });
  }
});

function findImageUrl(value, depth = 0) {
  if (!value || depth > 7) return null;
  if (typeof value === 'string') return /^https:\/\//i.test(value.trim()) ? value.trim() : null;
  if (Array.isArray(value)) { for (const item of value) { const found = findImageUrl(item, depth + 1); if (found) return found; } return null; }
  if (typeof value !== 'object') return null;
  for (const key of ['url', 'image', 'imageUrl', 'image_url', 'waifu', 'src', 'link']) { const found = findImageUrl(value[key], depth + 1); if (found) return found; }
  for (const child of Object.values(value)) { const found = findImageUrl(child, depth + 1); if (found) return found; }
  return null;
}

router.get('/waifu', async (_req, res) => {
  try {
    const response = await fetch('https://api-abztech.apps.mistral.run/images/anime?type=waifu', { headers: { Accept: 'image/*, application/json', 'User-Agent': 'DFS-API/1.0' }, signal: AbortSignal.timeout(30_000) });
    const contentType = response.headers.get('content-type') || '';
    if (!response.ok) return res.status(502).json({ success: false, error: 'Anime image provider is temporarily unavailable.' });
    if (contentType.startsWith('image/')) {
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length || bytes.length > 12 * 1024 * 1024) return res.status(502).json({ success: false, error: 'Anime image is empty or too large.' });
      return res.json({ success: true, imageData: `data:${contentType};base64,${bytes.toString('base64')}`, contentType, source: 'ABZTECH Anime API' });
    }
    const data = await response.json().catch(() => ({}));
    const imageUrl = findImageUrl(data);
    if (!imageUrl) return res.status(502).json({ success: false, error: 'Anime image provider returned no usable image.' });
    return res.json({ success: true, imageUrl, source: 'ABZTECH Anime API' });
  } catch (error) {
    console.error('Anime image provider failed:', error.name || 'request error');
    return res.status(502).json({ success: false, error: 'Anime image service is temporarily unavailable.' });
  }
});

router.get('/tts', async (req, res) => {
  const text = validQuery(req.query.text, 1, 1500);
  if (!text) return res.status(400).json({ success: false, error: 'Text must be 1–1,500 characters.' });
  const voice = /^[a-z0-9_-]{1,40}$/i.test(String(req.query.voice || '')) ? String(req.query.voice) : 'jane';
  try {
    const params = new URLSearchParams({ q: text, voicename: voice });
    const { data } = await requestJson(`https://ab-text-voice.abrahamdw882.workers.dev/?${params}`, {}, 45_000);
    const audioUrl = data.url || data.audio || data.result?.url;
    if (typeof audioUrl !== 'string' || !/^https:\/\//i.test(audioUrl)) return res.status(502).json({ success: false, error: 'Speech provider returned no audio link.' });
    return res.json({ success: true, audioUrl, source: 'AB Text Voice' });
  } catch (error) {
    console.error('TTS provider failed:', error.status || error.name || 'request error');
    return res.status(502).json({ success: false, error: 'Speech service is temporarily unavailable.' });
  }
});

function musicItem(provider, track, options = {}) {
  const rawUrl = options.url || track.permalink_url || track.permalink || track.shareurl || track.url || '';
  let url = /^https:\/\//i.test(String(rawUrl)) ? String(rawUrl) : null;
  if (!url && provider === 'audius') url = `https://audius.co/${track.slug || `track/${track.id || track.track_id}`}`;
  if (!url && provider === 'soundcloud') url = `https://soundcloud.com/tracks/${track.id}`;
  if (!url && provider === 'jamendo') url = `https://www.jamendo.com/track/${track.id}`;
  const audioUrl = options.audioUrl && /^https:\/\//i.test(options.audioUrl) ? options.audioUrl : null;
  let mediaToken = null;
  if (audioUrl) {
    mediaToken = issueAudioToken({ provider, url: audioUrl, headers: options.audioHeaders || {} });
  }
  return {
    provider, id: String(track.id || track.track_id || track.song_id || ''),
    title: cleanText(options.title || track.title || track.name || `${provider} track`, 180),
    artist: cleanText(options.artist || track.artist || track.artist_name || track.user?.name || track.user?.username || track.attributes?.artistName || provider, 140),
    duration: Number.isFinite(options.duration) ? options.duration : Number.isFinite(track.duration) ? track.duration : null,
    url, mediaToken, preview: options.preview === true,
    artwork: options.artwork || track.artwork?.['480x480'] || track.image || track.album?.images?.[0]?.url || track.attributes?.artwork?.url || null
  };
}

async function soundcloudToken() {
  const clientId = process.env.SOUNDCLOUD_CLIENT_ID;
  const clientSecret = process.env.SOUNDCLOUD_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('SoundCloud credentials are not configured.');
  const body = new URLSearchParams({ grant_type: 'client_credentials' });
  const response = await fetch('https://secure.soundcloud.com/oauth/token', { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body, signal: AbortSignal.timeout(15_000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error('SoundCloud authentication failed.');
  return data.access_token;
}

async function searchMusicProvider(provider, query) {
  if (provider === 'audius') {
    const params = new URLSearchParams({ query, limit: '5' });
    const { data } = await requestJson(`https://api.audius.co/v1/tracks/search?${params}`);
    return (data.data || []).map(track => musicItem(provider, track, { audioUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(track.id || track.track_id)}/stream` }));
  }
  if (provider === 'soundcloud') {
    const token = await soundcloudToken();
    const params = new URLSearchParams({ q: query, access: 'playable', limit: '5' });
    const { data } = await requestJson(`https://api.soundcloud.com/tracks?${params}`, { headers: { Authorization: `OAuth ${token}`, Accept: 'application/json' } });
    const tracks = Array.isArray(data) ? data : data.collection || [];
    return tracks.map(track => musicItem(provider, track, { audioUrl: track.stream_url || `https://api.soundcloud.com/tracks/${track.id}/stream`, audioHeaders: { Authorization: `OAuth ${token}` } }));
  }
  if (provider === 'jamendo') {
    const clientId = process.env.JAMENDO_CLIENT_ID;
    if (!clientId) throw new Error('Jamendo client ID is not configured.');
    const params = new URLSearchParams({ client_id: clientId, format: 'json', search: query, limit: '5', audioformat: 'mp32' });
    const { data } = await requestJson(`https://api.jamendo.com/v3.0/tracks/?${params}`);
    return (data.results || []).map(track => musicItem(provider, track, { audioUrl: track.audiodownload_allowed === false ? null : (track.audio || track.audiodownload) }));
  }
  if (provider === 'spotify') {
    const clientId = process.env.SPOTIFY_CLIENT_ID;
    const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new Error('Spotify credentials are not configured.');
    const tokenResponse = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials' }), signal: AbortSignal.timeout(15_000) });
    const tokenData = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenData.access_token) throw new Error('Spotify authentication failed.');
    const params = new URLSearchParams({ q: query, type: 'track', limit: '5' });
    const { data } = await requestJson(`https://api.spotify.com/v1/search?${params}`, { headers: { Authorization: `Bearer ${tokenData.access_token}` } });
    return (data.tracks?.items || []).map(track => musicItem(provider, track, { title: track.name, artist: track.artists?.map(item => item.name).join(', '), duration: Number(track.duration_ms || 0) / 1000, url: track.external_urls?.spotify, audioUrl: track.preview_url, preview: Boolean(track.preview_url), artwork: track.album?.images?.[0]?.url }));
  }
  if (provider === 'applemusic') {
    const token = process.env.APPLE_MUSIC_DEVELOPER_TOKEN;
    if (!token) throw new Error('Apple Music developer token is not configured.');
    const storefront = /^[a-z]{2}$/i.test(process.env.APPLE_MUSIC_STOREFRONT || '') ? process.env.APPLE_MUSIC_STOREFRONT : 'us';
    const params = new URLSearchParams({ term: query, types: 'songs', limit: '5' });
    const { data } = await requestJson(`https://api.music.apple.com/v1/catalog/${storefront}/search?${params}`, { headers: { Authorization: `Bearer ${token}` } });
    return (data.results?.songs?.data || []).map(track => musicItem(provider, track, { title: track.attributes?.name, artist: track.attributes?.artistName, url: track.attributes?.url, audioUrl: track.attributes?.previews?.[0]?.url, preview: Boolean(track.attributes?.previews?.[0]?.url), artwork: track.attributes?.artwork?.url?.replace('{w}', '600').replace('{h}', '600') }));
  }
  throw new Error('Unknown music provider.');
}

router.get('/music/search', async (req, res) => {
  const query = validQuery(req.query.q, 1, 180);
  if (!query) return res.status(400).json({ success: false, error: 'Enter a song or artist name.' });
  const provider = String(req.query.provider || '').toLowerCase();
  const providers = ['audius', 'soundcloud', 'jamendo', 'spotify', 'applemusic'];
  if (provider && !providers.includes(provider)) return res.status(400).json({ success: false, error: 'Unknown music provider.' });
  const names = provider ? [provider] : providers;
  const settled = await Promise.all(names.map(async name => {
    try { return { name, items: await searchMusicProvider(name, query), error: null }; }
    catch (error) { return { name, items: [], error: cleanText(error.message, 120) }; }
  }));
  const items = settled.flatMap(result => result.items).slice(0, 10);
  const failures = settled.filter(result => result.error).map(result => `${result.name}: ${result.error}`);
  return res.json({ success: true, items, failures });
});

const allowedAudioHosts = {
  audius: host => host === 'audius.co' || host.endsWith('.audius.co') || /^validator\.[a-f0-9]+\.r2\.cloudflarestorage\.com$/i.test(host),
  soundcloud: host => host === 'soundcloud.com' || host.endsWith('.soundcloud.com') || host.endsWith('.sndcdn.com'),
  jamendo: host => host === 'jamendo.com' || host.endsWith('.jamendo.com'),
  spotify: host => host === 'spotify.com' || host.endsWith('.spotify.com') || host.endsWith('.scdn.co'),
  applemusic: host => host === 'itunes.apple.com' || host.endsWith('.itunes.apple.com') || host.endsWith('.mzstatic.com')
};

router.get('/music/stream', async (req, res) => {
  const token = String(req.query.token || '');
  const entry = audioTokens.get(token);
  if (!entry || entry.expiresAt < Date.now()) {
    audioTokens.delete(token);
    return res.status(404).json({ success: false, error: 'Music link expired. Search again.' });
  }
  try {
    let url = new URL(entry.url);
    if (url.protocol !== 'https:' || !allowedAudioHosts[entry.provider]?.(url.hostname.toLowerCase())) return res.status(502).json({ success: false, error: 'Music provider returned an unsupported media host.' });
    let response;
    for (let redirects = 0; redirects <= 3; redirects += 1) {
      response = await fetch(url, { headers: entry.headers, redirect: 'manual', signal: AbortSignal.timeout(45_000) });
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      const location = response.headers.get('location');
      if (!location || redirects === 3) return res.status(502).json({ success: false, error: 'Music provider returned an invalid redirect.' });
      url = new URL(location, url);
      if (url.protocol !== 'https:' || !allowedAudioHosts[entry.provider]?.(url.hostname.toLowerCase())) return res.status(502).json({ success: false, error: 'Music provider redirected to an unsupported host.' });
    }
    if (!response?.ok) return res.status(502).json({ success: false, error: 'Music provider stream is unavailable.' });
    const type = String(response.headers.get('content-type') || '').split(';')[0].toLowerCase();
    if (!(type.startsWith('audio/') || type === 'application/octet-stream')) return res.status(502).json({ success: false, error: 'Music provider did not return audio.' });
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_AUDIO_BYTES) return res.status(502).json({ success: false, error: 'Audio is empty or exceeds the 15 MB limit.' });
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Length', bytes.length);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(bytes);
  } catch (error) {
    console.error('Music stream failed:', error.name || 'request error');
    return res.status(502).json({ success: false, error: 'Music provider stream is temporarily unavailable.' });
  }
});

router.post('/upload', express.raw({ type: 'application/octet-stream', limit: MAX_UPLOAD_BYTES }), async (req, res) => {
  const bytes = Buffer.from(req.body || []);
  if (!bytes.length || bytes.length > MAX_UPLOAD_BYTES) return res.status(400).json({ success: false, error: 'Upload must be 1–20 MB.' });
  const filename = String(req.get('x-file-name') || 'media.bin').replace(/[\\/\r\n\0]/g, '_').slice(0, 100);
  const mime = String(req.get('x-file-mime') || 'application/octet-stream').slice(0, 100);
  try {
    const form = new FormData();
    form.append('reqtype', 'fileupload');
    form.append('fileToUpload', new Blob([bytes], { type: mime }), filename);
    const response = await fetch('https://catbox.moe/user/api.php', { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) });
    const url = (await response.text()).trim();
    if (!response.ok || !/^https:\/\//i.test(url)) return res.status(502).json({ success: false, error: 'Media host did not return a public HTTPS URL.' });
    return res.json({ success: true, url, source: 'Catbox' });
  } catch (error) {
    console.error('Media upload failed:', error.name || 'request error');
    return res.status(502).json({ success: false, error: 'Media upload service is temporarily unavailable.' });
  }
});

module.exports = router;
