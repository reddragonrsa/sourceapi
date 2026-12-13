'use strict';
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const router = express.Router();

async function searchCommons(term, limit = 16) {
  const params = new URLSearchParams({ action: 'query', format: 'json', generator: 'search', gsrsearch: `filetype:bitmap ${term}`, gsrnamespace: '6', gsrlimit: String(limit), prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '800', origin: '*' });
  const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, { headers: { 'User-Agent': 'RedDragon-API/1.0 (image search)' }, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error('Commons request failed');
  const data = await response.json();
  const pages = Object.values(data.query?.pages || {});
  return pages.map(page => {
    const info = page.imageinfo?.[0] || {};
    const meta = info.extmetadata || {};
    return { id: page.pageid, title: page.title?.replace(/^File:/, ''), imageUrl: info.thumburl || info.url || null, sourceUrl: info.descriptionurl || null, license: meta.LicenseShortName?.value || meta.UsageTerms?.value || null, artist: meta.Artist?.value?.replace(/<[^>]*>/g, '').slice(0, 240) || null };
  }).filter(item => item.imageUrl);
}

router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2 || q.length > 120) return res.status(400).json({ success: false, error: 'Search query must be 2–120 characters.' });
  try { return res.json({ success: true, source: 'Wikimedia Commons', results: await searchCommons(q) }); }
  catch { return res.status(502).json({ success: false, error: 'Image search is temporarily unavailable.' }); }
});

router.get('/random', async (req, res) => {
  const category = String(req.query.category || 'nature').trim().slice(0, 80);
  try {
    const results = await searchCommons(category, 30);
    if (!results.length) return res.status(404).json({ success: false, error: 'No images found for that category.' });
    return res.json({ success: true, source: 'Wikimedia Commons', result: results[Math.floor(Math.random() * results.length)] });
  } catch { return res.status(502).json({ success: false, error: 'Random image service is temporarily unavailable.' }); }
});

router.post('/generate', rateLimit({ windowMs: 60_000, limit: 4, standardHeaders: 'draft-7', legacyHeaders: false }), async (req, res) => {
  const token = process.env.HF_TOKEN || process.env.HUGGINGFACEHUB_API_TOKEN;
  const endpoint = process.env.HF_IMAGE_ENDPOINT_URL;
  const prompt = String(req.body?.prompt || '').trim();
  if (prompt.length < 3 || prompt.length > 800) return res.status(400).json({ success: false, error: 'Prompt must be 3–800 characters.' });
  if (!token || !endpoint) return res.status(503).json({ success: false, code: 'IMAGE_GENERATION_NOT_CONFIGURED', error: 'Image generation is not configured. Set HF_TOKEN and HF_IMAGE_ENDPOINT_URL on the backend.' });
  let parsed;
  try { parsed = new URL(endpoint); } catch { return res.status(503).json({ success: false, error: 'HF_IMAGE_ENDPOINT_URL is invalid.' }); }
  const host = parsed.hostname.toLowerCase();
  const trustedHost = host === 'huggingface.co' || host.endsWith('.huggingface.co') || host === 'huggingface.tech' || host.endsWith('.huggingface.tech') || host.endsWith('.endpoints.huggingface.cloud');
  if (parsed.protocol !== 'https:' || !trustedHost) return res.status(503).json({ success: false, error: 'Image endpoint must be an HTTPS Hugging Face host.' });

  try {
    const upstream = await fetch(endpoint, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'image/*, application/json' }, body: JSON.stringify({ inputs: prompt }), signal: AbortSignal.timeout(90_000) });
    const contentType = upstream.headers.get('content-type') || '';
    if (!upstream.ok) return res.status(upstream.status === 401 || upstream.status === 403 ? 502 : upstream.status).json({ success: false, error: 'The image provider could not complete the request.', providerStatus: upstream.status });
    if (!contentType.startsWith('image/')) return res.status(502).json({ success: false, error: 'The image provider returned an unsupported response.' });
    const bytes = Buffer.from(await upstream.arrayBuffer());
    if (!bytes.length || bytes.length > 12 * 1024 * 1024) return res.status(502).json({ success: false, error: 'The generated image was empty or exceeded the 12 MB limit.' });
    return res.json({ success: true, imageData: `data:${contentType};base64,${bytes.toString('base64')}`, contentType, bytes: bytes.length });
  } catch (error) {
    console.error('HF image request failed:', error?.name || 'request error');
    return res.status(502).json({ success: false, error: 'Image generation is temporarily unavailable.' });
  }
});

module.exports = router;
