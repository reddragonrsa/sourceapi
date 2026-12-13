'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { requireAIKey } = require('./auth');
const hf = require('../../services/huggingface');

const router = express.Router();
const publicLimit = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const generationLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false });
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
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

router.get('/search', publicLimit, async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2 || q.length > 120) return res.status(400).json({ success: false, error: { code: 'INVALID_QUERY', message: 'q must contain 2 to 120 characters.' } });
    const limit = Math.max(1, Math.min(20, Number.parseInt(req.query.limit, 10) || 10));
    const data = await commons({ action: 'query', generator: 'search', gsrsearch: q, gsrnamespace: 6, gsrlimit: limit, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: 1200 });
    const results = Object.values(data.query?.pages || {}).map(mapPage).filter(Boolean);
    return res.json({ success: true, source: 'Wikimedia Commons', attributionRequired: true, results });
  } catch (error) { return res.status(error.status || 502).json({ success: false, error: { code: 'IMAGE_SEARCH_FAILED', message: 'Image search provider is temporarily unavailable.' } }); }
});

router.get('/:pageId', publicLimit, async (req, res) => {
  if (!/^\d+$/.test(req.params.pageId)) return res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'pageId must be numeric.' } });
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

module.exports = router;
