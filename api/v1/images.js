'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { requireAIKey } = require('./auth');
const hf = require('../../services/huggingface');
const { randomUUID } = require('node:crypto');
const { safeFetch, readLimited, readJsonLimited } = require('../../services/safe-fetch');

const router = express.Router();
const publicLimit = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const generationLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false });
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const GOOGLE_CSE_API = 'https://customsearch.googleapis.com/customsearch/v1';
const GOOGLE_RESULT_TTL_MS = 10 * 60 * 1000;
const GOOGLE_RESULTS = new Map();
const SAFE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
const USER_AGENT = process.env.IMAGE_USER_AGENT || 'RedDragonRSA-API/1.0 (+https://github.com/reddragonrsa/sourceapi)';

async function commons(params) {
  const url = new URL(COMMONS_API);
  for (const [key, value] of Object.entries({ ...params, format: 'json', origin: '*' })) url.searchParams.set(key, String(value));
  const response = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(12_000) });
  if (!response.ok) {
    const error = new Error('Wikimedia Commons request failed.');
    error.status = response.status === 429 ? 429 : 502;
    throw error;
  }
  return response.json();
}

function plain(value) {
  if (value && typeof value === 'object') value = value.value;
  return typeof value === 'string' ? value.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').trim() : '';
}

function mapPage(page) {
  const info = page.imageinfo?.[0] || {};
  const meta = info.extmetadata || {};
  const sourceUrl = info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title || '')}`;
  const originalUrl = info.thumburl && /^https:\/\/upload\.wikimedia\.org\//i.test(info.thumburl) ? info.thumburl : info.url;
  if (!originalUrl || !/^https:\/\/upload\.wikimedia\.org\//i.test(originalUrl)) return null;
  const licenseName = plain(meta.LicenseShortName) || 'License not specified';
  const artist = plain(meta.Artist) || plain(meta.Credit) || 'Unknown';
  return {
    pageId: page.pageid,
    title: page.title,
    imageUrl: originalUrl,
    pageUrl: sourceUrl,
    width: info.width || null,
    height: info.height || null,
    mimeType: info.mime || null,
    attribution: { creator: artist, license: licenseName, licenseUrl: plain(meta.LicenseUrl) || null, source: sourceUrl }
  };
}

function pruneGoogleResults() {
  const now = Date.now();
  for (const [id, entry] of GOOGLE_RESULTS) if (entry.expiresAt <= now) GOOGLE_RESULTS.delete(id);
  while (GOOGLE_RESULTS.size >= 500) GOOGLE_RESULTS.delete(GOOGLE_RESULTS.keys().next().value);
}

function saveGoogleItem(item) {
  const imageUrl = typeof item?.link === 'string' ? item.link : '';
  if (!/^https:\/\//i.test(imageUrl)) return null;
  pruneGoogleResults();
  const id = randomUUID();
  const source = String(item.image?.contextLink || '');
  const result = {
    pageId: id,
    title: String(item.title || 'Google image result').slice(0, 300),
    imageUrl: `/api/v1/images/file/${id}`,
    pageUrl: source || String(item.displayLink || ''),
    width: Number(item.image?.width) || null,
    height: Number(item.image?.height) || null,
    mimeType: String(item.mime || ''),
    attribution: { creator: 'Unknown', license: 'Unknown; verify usage rights on the source page.', licenseUrl: null, source }
  };
  GOOGLE_RESULTS.set(id, { ...result, imageUrl, expiresAt: Date.now() + GOOGLE_RESULT_TTL_MS });
  return result;
}

async function googleSearch(query, limit) {
  const key = process.env.GOOGLE_CSE_API_KEY;
  const cx = process.env.GOOGLE_CSE_ID;
  if (!key || !cx) {
    const error = new Error('Google image search is not configured. Set GOOGLE_CSE_API_KEY and GOOGLE_CSE_ID for an existing Custom Search JSON API account.');
    error.status = 503;
    error.code = 'GOOGLE_IMAGE_NOT_CONFIGURED';
    throw error;
  }
  const results = [];
  for (let start = 1; results.length < limit && start <= 91; start += 10) {
    const count = Math.min(10, limit - results.length);
    const url = new URL(GOOGLE_CSE_API);
    url.search = new URLSearchParams({ key, cx, q: query, searchType: 'image', num: String(count), start: String(start), safe: 'active' }).toString();
    const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12_000) });
    const data = await readJsonLimited(response, 2 * 1024 * 1024).catch(() => ({}));
    if (!response.ok || data.error) {
      const error = new Error('Google Custom Search image request failed. Check API access, engine ID, and quota.');
      error.status = response.status === 429 ? 429 : response.status === 403 || response.status === 400 ? 503 : 502;
      error.code = response.status === 429 ? 'GOOGLE_IMAGE_RATE_LIMITED' : 'GOOGLE_IMAGE_PROVIDER_ERROR';
      throw error;
    }
    const items = Array.isArray(data.items) ? data.items : [];
    results.push(...items.map(saveGoogleItem).filter(Boolean));
    if (items.length < count) break;
  }
  return results.slice(0, limit);
}

async function sendGoogleImageFile(req, res, entry) {
  if (!entry || entry.expiresAt <= Date.now()) {
    GOOGLE_RESULTS.delete(req.params.pageId);
    return res.status(404).json({ success: false, error: { code: 'IMAGE_NOT_FOUND', message: 'Google image result expired or was not found.' } });
  }
  try {
    const response = await safeFetch(entry.imageUrl, { headers: { Accept: 'image/*', 'User-Agent': USER_AGENT } }, { timeoutMs: 20_000, maxRedirects: 3 });
    const mime = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!response.ok || !SAFE_IMAGE_TYPES.has(mime)) {
      await response.body?.cancel().catch(() => {});
      return res.status(502).json({ success: false, error: { code: 'IMAGE_DOWNLOAD_FAILED', message: 'Google result did not provide a supported image.' } });
    }
    const buffer = await readLimited(response, 12 * 1024 * 1024);
    res.set('Content-Type', mime);
    res.set('Content-Length', String(buffer.length));
    res.set('Cache-Control', 'private, max-age=60');
    return res.send(buffer);
  } catch (error) {
    const code = /size limit/i.test(error.message) ? 'IMAGE_TOO_LARGE' : 'IMAGE_DOWNLOAD_FAILED';
    return res.status(502).json({ success: false, error: { code, message: code === 'IMAGE_TOO_LARGE' ? error.message : 'Google image source could not be safely relayed.' } });
  }
}

router.get('/file/:pageId', publicLimit, async (req, res) => {
  const googleEntry = GOOGLE_RESULTS.get(req.params.pageId);
  if (googleEntry) return sendGoogleImageFile(req, res, googleEntry);
  if (!/^\d+$/.test(req.params.pageId)) {
    const expiredGoogleId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.pageId);
    return res.status(expiredGoogleId ? 404 : 400).json({ success: false, error: { code: expiredGoogleId ? 'IMAGE_NOT_FOUND' : 'INVALID_ID', message: expiredGoogleId ? 'Image result expired or was not found.' : 'pageId must be numeric or a current Google image result ID.' } });
  }
  try {
    const data = await commons({ action: 'query', pageids: req.params.pageId, prop: 'imageinfo', iiprop: 'url|mime', iiurlwidth: 1200 });
    const page = Object.values(data.query?.pages || {})[0];
    const image = page ? mapPage(page) : null;
    if (!image) return res.status(404).json({ success: false, error: { code: 'IMAGE_NOT_FOUND', message: 'No Commons image exists with that page ID.' } });
    const response = await safeFetch(image.imageUrl, { headers: { Accept: 'image/*', 'User-Agent': USER_AGENT } }, { timeoutMs: 20_000, maxRedirects: 2 });
    const mime = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!response.ok || !SAFE_IMAGE_TYPES.has(mime)) return res.status(502).json({ success: false, error: { code: 'IMAGE_DOWNLOAD_FAILED', message: 'The image provider returned an invalid response.' } });
    const buffer = await readLimited(response, 12 * 1024 * 1024);
    res.set('Content-Type', mime);
    res.set('Content-Length', String(buffer.length));
    res.set('Cache-Control', 'public, max-age=300');
    return res.send(buffer);
  } catch (error) {
    return res.status(502).json({ success: false, error: { code: 'IMAGE_DOWNLOAD_FAILED', message: error.message === 'Image exceeds the media size limit.' ? error.message : 'Image provider is temporarily unavailable.' } });
  }
});

router.get('/search', (req, res, next) => {
  const requestedSource = typeof req.query.source === 'string' ? req.query.source.toLowerCase() : 'google';
  if (requestedSource === 'commons') return next();
  return requireAIKey(req, res, next);
}, publicLimit, async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 2 || q.length > 120) return res.status(400).json({ success: false, error: { code: 'INVALID_QUERY', message: 'q must contain 2 to 120 characters.' } });
  const limit = Math.max(1, Math.min(20, Number.parseInt(req.query.limit, 10) || 10));
  const source = typeof req.query.source === 'string' ? req.query.source.toLowerCase() : 'google';
  if (source === 'commons') {
    try {
      const data = await commons({ action: 'query', generator: 'search', gsrsearch: q, gsrnamespace: 6, gsrlimit: limit, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: 1200 });
      const results = Object.values(data.query?.pages || {}).map(mapPage).filter(Boolean);
      return res.json({ success: true, source: 'Wikimedia Commons', attributionRequired: true, results });
    } catch (error) { return res.status(error.status || 502).json({ success: false, error: { code: 'IMAGE_SEARCH_FAILED', message: 'Wikimedia Commons search is temporarily unavailable.' } }); }
  }
  if (source !== 'google') return res.status(400).json({ success: false, error: { code: 'INVALID_SOURCE', message: 'source must be google or commons.' } });
  try {
    const results = await googleSearch(q, limit);
    return res.json({ success: true, source: 'Google Images', licenseCheckRequired: true, results });
  } catch (error) {
    return res.status(error.status || 502).json({ success: false, error: { code: error.code || 'IMAGE_SEARCH_FAILED', message: error.message || 'Google image search is temporarily unavailable.' } });
  }
});

router.get('/:pageId', publicLimit, async (req, res) => {
  const googleEntry = GOOGLE_RESULTS.get(req.params.pageId);
  if (googleEntry && googleEntry.expiresAt > Date.now()) {
    const { expiresAt, imageUrl, ...image } = googleEntry;
    return res.json({ success: true, source: 'Google Images', licenseCheckRequired: true, image });
  }
  if (!/^\d+$/.test(req.params.pageId)) {
    const expiredGoogleId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.pageId);
    return res.status(expiredGoogleId ? 404 : 400).json({ success: false, error: { code: expiredGoogleId ? 'IMAGE_NOT_FOUND' : 'INVALID_ID', message: expiredGoogleId ? 'Google image result expired or was not found.' : 'pageId must be numeric or a current Google image result ID.' } });
  }
  try {
    const data = await commons({ action: 'query', pageids: req.params.pageId, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata' });
    const page = Object.values(data.query?.pages || {})[0];
    const result = page ? mapPage(page) : null;
    if (!result) return res.status(404).json({ success: false, error: { code: 'IMAGE_NOT_FOUND', message: 'No Commons image exists with that page ID.' } });
    return res.json({ success: true, source: 'Wikimedia Commons', attributionRequired: true, image: result });
  } catch (error) { return res.status(error.status || 502).json({ success: false, error: { code: 'IMAGE_LOOKUP_FAILED', message: 'Image metadata provider is temporarily unavailable.' } }); }
});

router.post('/generate', requireAIKey, generationLimit, async (req, res) => {
  try {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt || prompt.length > 1200) return res.status(400).json({ success: false, error: { code: 'INVALID_PROMPT', message: 'prompt must contain 1 to 1200 characters.' } });
    const image = await hf.generateImage(prompt);
    res.set('Cache-Control', 'no-store');
    return res.type(image?.type || 'image/png').send(Buffer.from(await image.arrayBuffer()));
  } catch (error) { const mapped = hf.mapProviderError(error); return res.status(mapped.status || 502).json({ success: false, error: { code: mapped.code || 'IMAGE_GENERATION_FAILED', message: mapped.message || 'Image generation failed.' } }); }
});

router.googleSearch = googleSearch;
router.googleResults = GOOGLE_RESULTS;
module.exports = router;
