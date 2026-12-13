'use strict';

const express = require('express');

const router = express.Router();
const APTOIDE_SEARCH = 'https://ws75.aptoide.com/api/7/apps/search';

router.get('/search', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const limit = Math.max(1, Math.min(10, Number.parseInt(req.query.limit, 10) || 5));
  if (query.length < 2 || query.length > 100) return res.status(400).json({ success: false, error: { code: 'INVALID_QUERY', message: 'q must contain 2 to 100 characters.' } });
  try {
    const url = new URL(APTOIDE_SEARCH);
    url.searchParams.set('query', query);
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('lang', 'en');
    url.searchParams.set('trusted', 'true');
    const response = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'RedDragonRSA-API/1.0' }, signal: AbortSignal.timeout(15_000) });
    const body = await response.json().catch(() => null);
    if (!response.ok || body?.info?.status !== 'OK' || !Array.isArray(body?.datalist?.list)) {
      return res.status(502).json({ success: false, error: { code: 'APK_PROVIDER_ERROR', message: 'Aptoide app search is temporarily unavailable.' } });
    }
    const results = body.datalist.list.slice(0, limit).map((app) => ({
      id: app.id,
      name: app.name || 'Unknown app',
      packageName: app.package || null,
      developer: app.developer?.name || app.store?.name || 'Unknown developer',
      version: app.file?.vername || null,
      size: Number(app.file?.filesize || app.size) || null,
      rating: Number(app.stats?.rating?.avg) || null,
      downloads: Number(app.stats?.downloads) || 0,
      trust: app.file?.malware?.rank || null,
      icon: /^https:\/\//i.test(app.icon || '') ? app.icon : null,
      downloadUrl: /^https:\/\//i.test(app.file?.path || '') ? app.file.path : null,
      appUrl: app.package ? `https://en.aptoide.com/app/${encodeURIComponent(app.package)}` : null
    })).filter((app) => app.name && app.downloadUrl);
    return res.json({ success: true, source: 'Aptoide', query, results });
  } catch {
    return res.status(502).json({ success: false, error: { code: 'APK_PROVIDER_ERROR', message: 'Aptoide app search is temporarily unavailable.' } });
  }
});

module.exports = router;
