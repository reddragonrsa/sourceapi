'use strict';

const express = require('express');
const { randomUUID } = require('node:crypto');
const youtube = require('./youtube');
const { safeFetch, validatePublicHttps, readLimited, readJsonLimited } = require('../../services/safe-fetch');

const router = express.Router();
const RESOLVER_TIMEOUT_MS = 25_000;
const MEDIA_TIMEOUT_MS = 60_000;
const MEDIA_TOKEN_TTL_MS = 2 * 60_000;
const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
const MEDIA_TOKENS = new Map();
const ALLOWED_MIME = /^(?:video\/|audio\/|image\/|application\/octet-stream$)/i;
const PLATFORM_HOSTS = {
  tiktok: ['tiktok.com'],
  instagram: ['instagram.com'],
  facebook: ['facebook.com', 'fb.watch'],
  x: ['x.com', 'twitter.com', 't.co'],
  pinterest: ['pinterest.com', 'pin.it'],
  reddit: ['reddit.com', 'redd.it']
};
const PLATFORM_ALIASES = { twitter: 'x', tw: 'x', fb: 'facebook', ig: 'instagram', tt: 'tiktok' };
const PROVIDERS = {
  tiktok: [
    { name: 'Siputzx', url: 'https://api.siputzx.my.id/api/download/tiktok', method: 'GET' },
    { name: 'TikWM', url: 'https://www.tikwm.com/api/', method: 'POST' }
  ],
  instagram: [
    { name: 'Siputzx', url: 'https://api.siputzx.my.id/api/download/instagram', method: 'GET' },
    { name: 'Neastooid', url: 'https://api.neastooid.xyz/api/downloader/igdl', method: 'GET' },
    { name: 'BK9', url: 'https://bk9.fun/download/instagram2', method: 'GET' }
  ],
  facebook: [
    { name: 'OmegaTech', url: 'https://api.omegatech.app/api/download/Facebook', method: 'POST' },
    { name: 'NexRay', url: 'https://api.nexray.eu.cc/downloader/facebook', method: 'GET' },
    { name: 'BK9', url: 'https://bk9.fun/download/videodownloader', method: 'GET' }
  ],
  x: [
    { name: 'Siputzx', url: 'https://api.siputzx.my.id/api/download/twitter', method: 'GET' },
    { name: 'OmegaTech', url: 'https://omegatech-api.dixonomega.tech/downloader/all', method: 'GET' }
  ],
  pinterest: [{ name: 'OmegaTech', url: 'https://omegatech-api.dixonomega.tech/downloader/all', method: 'GET' }],
  reddit: [{ name: 'OmegaTech', url: 'https://omegatech-api.dixonomega.tech/downloader/all', method: 'GET' }]
};

function hostMatches(hostname, domains) {
  const host = hostname.toLowerCase().replace(/^www\./, '');
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function validatePlatformUrl(value, platform) {
  let url;
  try { url = new URL(value); } catch { throw Object.assign(new Error('url must be a valid HTTPS link.'), { status: 400, code: 'INVALID_URL' }); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || !hostMatches(url.hostname, PLATFORM_HOSTS[platform] || [])) {
    throw Object.assign(new Error(`url must be an HTTPS ${platform} link.`), { status: 400, code: 'UNSUPPORTED_URL' });
  }
  if (platform === 'facebook' && hostMatches(url.hostname, ['facebook.com']) && /^\/share\//i.test(url.pathname)) {
    // Facebook share links are accepted by the resolver; each provider may or may not resolve them.
  }
  return url;
}

function findMedia(value, key = '', depth = 0) {
  if (depth > 10 || value == null) return null;
  if (typeof value === 'string') {
    if (!/^https:\/\//i.test(value) || /thumb|thumbnail|image|avatar|preview|cover|poster|profile/i.test(key)) return null;
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) { const found = findMedia(item, key, depth + 1); if (found) return found; }
    return null;
  }
  if (typeof value === 'object') {
    const preferred = ['video', 'video_hd', 'hd', 'downloadUrl', 'download_url', 'download', 'directUrl', 'videoUrl', 'play', 'hdplay', 'url', 'link', 'audio'];
    for (const name of preferred) if (name in value) { const found = findMedia(value[name], name, depth + 1); if (found) return found; }
    for (const [name, child] of Object.entries(value)) { const found = findMedia(child, name, depth + 1); if (found) return found; }
  }
  return null;
}

function findTitle(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8) return '';
  for (const key of ['title', 'videoTitle', 'video_title', 'name']) if (typeof value[key] === 'string' && value[key].trim()) return value[key].trim().slice(0, 300);
  for (const key of ['data', 'result', 'video', 'media', 'metadata']) { const found = findTitle(value[key], depth + 1); if (found) return found; }
  return '';
}

async function fetchProvider(provider, sourceUrl) {
  let url = new URL(provider.url);
  const headers = { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 RedDragonRSA-API/1.0' };
  const options = { headers, signal: AbortSignal.timeout(RESOLVER_TIMEOUT_MS) };
  if (provider.method === 'POST') {
    url.searchParams.set('url', sourceUrl);
    options.method = 'POST';
    options.headers = { ...headers, 'Content-Type': 'application/json' };
    options.body = JSON.stringify({ url: sourceUrl, input: sourceUrl, action: 'download', quality: 'hd', count: 12, cursor: 0, web: 1, hd: 1 });
  } else {
    url.searchParams.set('url', sourceUrl);
  }
  const response = await fetch(url, options);
  const body = await readJsonLimited(response, 3 * 1024 * 1024).catch((error) => { throw new Error(error.message || 'Invalid provider response.'); });
  if (!response.ok || !body || typeof body !== 'object' || body.success === false || body.status === false || body.error) throw new Error(`Provider returned HTTP ${response.status || 502}.`);
  const mediaUrl = findMedia(body);
  if (!mediaUrl) throw new Error('Provider returned no media URL.');
  await validatePublicHttps(mediaUrl);
  return { mediaUrl, title: findTitle(body) || `${provider.name} media`, provider: provider.name };
}

function mintMediaToken(record) {
  const now = Date.now();
  for (const [token, entry] of MEDIA_TOKENS) if (entry.expiresAt <= now) MEDIA_TOKENS.delete(token);
  while (MEDIA_TOKENS.size >= 100) MEDIA_TOKENS.delete(MEDIA_TOKENS.keys().next().value);
  const token = randomUUID();
  MEDIA_TOKENS.set(token, { ...record, expiresAt: now + MEDIA_TOKEN_TTL_MS });
  return token;
}

async function resolvePlatform(platform, sourceUrl) {
  const providers = PROVIDERS[platform] || [];
  const failures = [];
  for (const provider of providers) {
    try { return await fetchProvider(provider, sourceUrl); }
    catch (error) { failures.push(`${provider.name}: ${String(error.message || error).slice(0, 100)}`); }
  }
  const error = new Error(`No ${platform} resolver returned media. ${failures.join(' | ')}`.slice(0, 500));
  error.status = 502;
  error.code = 'DOWNLOADER_PROVIDER_ERROR';
  throw error;
}

router.get('/', (_req, res) => res.json({ success: true, platforms: ['youtube', 'tiktok', 'instagram', 'facebook', 'x', 'twitter', 'pinterest', 'reddit', 'direct'], routes: ['/api/v1/downloaders/:platform/resolve?url=...', '/api/v1/downloaders/direct/resolve?url=...', '/api/v1/downloaders/media/:token'], youtubeCompatibilityRoute: '/api/v1/youtube/download?url=...&format=audio|video' }));

router.get('/direct/resolve', async (req, res) => {
  const raw = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!raw || raw.length > 2048) return res.status(400).json({ success: false, error: { code: 'INVALID_URL', message: 'url must contain a public HTTPS media URL under 2048 characters.' } });
  try {
    const url = await validatePublicHttps(raw);
    const token = mintMediaToken({ mediaUrl: url.href, platform: 'direct', provider: 'direct', title: url.pathname.split('/').pop() || 'Direct media' });
    return res.json({ success: true, platform: 'direct', provider: 'direct', title: url.pathname.split('/').pop() || 'Direct media', downloadUrl: `/api/v1/downloaders/media/${token}`, expiresInSeconds: 120 });
  } catch (error) {
    return res.status(400).json({ success: false, error: { code: 'UNSAFE_URL', message: error.message || 'Direct link is not a public HTTPS URL.' } });
  }
});

router.get('/:platform/resolve', async (req, res) => {
  const requestedPlatform = req.params.platform.toLowerCase();
  const platform = PLATFORM_ALIASES[requestedPlatform] || requestedPlatform;
  const raw = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (platform === 'youtube') {
    const url = raw;
    if (!youtube.validYoutubeUrl || !youtube.validYoutubeUrl(url)) return res.status(400).json({ success: false, error: { code: 'INVALID_URL', message: 'url must be a valid HTTPS YouTube video URL.' } });
    const format = req.query.format === 'audio' ? 'audio' : 'video';
    try {
      const result = await youtube.resolveForDownloader(url, format, req.query.provider);
      return res.json(result);
    } catch (error) { return res.status(error.status || 502).json({ success: false, error: { code: error.code || 'YOUTUBE_DOWNLOAD_FAILED', message: error.message || 'YouTube download failed.' } }); }
  }
  if (!Object.hasOwn(PLATFORM_HOSTS, platform)) return res.status(404).json({ success: false, error: { code: 'UNSUPPORTED_PLATFORM', message: 'Supported platforms: YouTube, TikTok, Instagram, Facebook, X/Twitter, Pinterest, Reddit and direct media.' } });
  if (!raw || raw.length > 2048) return res.status(400).json({ success: false, error: { code: 'INVALID_URL', message: 'url must contain a platform link under 2048 characters.' } });
  let sourceUrl;
  try { sourceUrl = validatePlatformUrl(raw, platform).href; }
  catch (error) { return res.status(error.status || 400).json({ success: false, error: { code: error.code || 'INVALID_URL', message: error.message } }); }
  try {
    const result = await resolvePlatform(platform, sourceUrl);
    const token = mintMediaToken({ ...result, platform });
    return res.json({ success: true, platform, title: result.title, provider: result.provider, downloadUrl: `/api/v1/downloaders/media/${token}`, expiresInSeconds: 120 });
  } catch (error) {
    return res.status(error.status || 502).json({ success: false, error: { code: error.code || 'DOWNLOADER_PROVIDER_ERROR', message: error.message || `${platform} download is temporarily unavailable.` } });
  }
});

router.get('/media/:token', async (req, res) => {
  const entry = MEDIA_TOKENS.get(req.params.token);
  if (!entry || entry.expiresAt <= Date.now()) {
    MEDIA_TOKENS.delete(req.params.token);
    return res.status(404).json({ success: false, error: { code: 'MEDIA_TOKEN_EXPIRED', message: 'The DFS media link expired. Request a new download.' } });
  }
  try {
    const response = await safeFetch(entry.mediaUrl, { headers: { Accept: '*/*', 'User-Agent': 'Mozilla/5.0 RedDragonRSA-API/1.0' } }, { timeoutMs: MEDIA_TIMEOUT_MS, maxRedirects: 3 });
    const mime = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!response.ok || !ALLOWED_MIME.test(mime)) {
      await response.body?.cancel().catch(() => {});
      return res.status(502).json({ success: false, error: { code: 'MEDIA_INVALID', message: 'The provider did not return a supported media file.' } });
    }
    const buffer = await readLimited(response, MAX_MEDIA_BYTES);
    res.set('Content-Type', mime || 'application/octet-stream');
    res.set('Content-Length', String(buffer.length));
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-DFS-Media-Provider', entry.provider);
    return res.send(buffer);
  } catch (error) {
    const tooLarge = /size limit/i.test(error.message);
    return res.status(502).json({ success: false, error: { code: tooLarge ? 'MEDIA_TOO_LARGE' : 'MEDIA_RELAY_FAILED', message: tooLarge ? error.message : 'DFS could not safely relay the resolved media.' } });
  }
});

router.resolvePlatform = resolvePlatform;
router.validatePlatformUrl = validatePlatformUrl;
router.findMedia = findMedia;
router.mediaTokens = MEDIA_TOKENS;
module.exports = router;
