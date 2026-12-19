'use strict';

const express = require('express');
const router = express.Router();

const APTOIDE_API = 'https://ws75.aptoide.com/api/7';
const REQUEST_TIMEOUT = 20000;
const MAX_APK_BYTES = 200 * 1024 * 1024;

function clean(value, max = 180) {
  return String(value ?? '').replace(/[\\r\\n]+/g, ' ').trim().slice(0, max);
}

function aptoideApp(root) {
  return root?.nodes?.meta?.data || root?.data?.app || root?.app || null;
}

async function aptoideGet(url) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'DFS-SourceAPI/1.0' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error('Aptoide responded with HTTP ' + response.status);
  if (!data || data.info?.status && data.info.status !== 'OK') {
    throw new Error(data?.info?.status || 'Aptoide returned invalid JSON.');
  }
  return data;
}

function mapApp(item) {
  const file = item?.file || item?.versions?.[0]?.file || {};
  return {
    id: item?.id ?? null,
    name: clean(item?.name, 120),
    package: clean(item?.package, 160),
    version: clean(file.vername || item?.vername || item?.version),
    versionCode: file.vercode ?? item?.vercode ?? null,
    size: file.filesize ?? item?.size ?? null,
    developer: clean(item?.store?.name || item?.developer || item?.uname),
    downloads: item?.stats?.downloads ?? item?.downloads ?? null,
    rating: item?.stats?.rating?.avg ?? item?.rating ?? null,
    malware: clean(item?.file?.malware?.rank || item?.malware?.rank || 'Unknown'),
    icon: item?.icon ?? null
  };
}

function packageName(value) {
  const valueClean = String(value || '').trim();
  if (!/^[A-Za-z0-9_]+(?:\\.[A-Za-z0-9_]+)+$/.test(valueClean)) {
    throw new Error('Provide a valid Android package name, e.g. com.whatsapp.');
  }
  return valueClean;
}

router.get('/search', async (req, res) => {
  const query = String(req.query.q || '').trim();
  const limit = Math.min(15, Math.max(1, Number(req.query.limit) || 8));
  if (query.length < 2 || query.length > 100) {
    return res.status(400).json({ success: false, error: 'Search query must contain 2 to 100 characters.' });
  }
  try {
    const url = new URL(APTOIDE_API + '/apps/search');
    url.searchParams.set('query', query);
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('mature', 'false');
    const data = await aptoideGet(url);
    const list = data?.datalist?.list || data?.apps || [];
    return res.json({
      success: true,
      provider: 'Aptoide',
      total: Number(data?.datalist?.total) || list.length,
      results: list.map(mapApp).filter(app => app.name && app.package)
    });
  } catch (error) {
    return res.status(502).json({ success: false, provider: 'Aptoide', error: 'APK search failed: ' + clean(error.message) });
  }
});

router.get('/details', async (req, res) => {
  let pkg;
  try { pkg = packageName(req.query.package); }
  catch (error) { return res.status(400).json({ success: false, error: error.message }); }

  try {
    const url = new URL(APTOIDE_API + '/app/get');
    url.searchParams.set('package_name', pkg);
    const data = await aptoideGet(url);
    const app = aptoideApp(data);
    if (!app) return res.status(404).json({ success: false, error: 'Aptoide app was not found.' });
    const mapped = mapApp(app);
    if (!mapped.package) mapped.package = pkg;
    mapped.description = clean(app.description, 1000);
    mapped.downloadUrl = app.file?.path || null;
    return res.json({ success: true, provider: 'Aptoide', ...mapped });
  } catch (error) {
    return res.status(502).json({ success: false, provider: 'Aptoide', error: 'APK details failed: ' + clean(error.message) });
  }
});

router.get('/download', async (req, res) => {
  let pkg;
  try { pkg = packageName(req.query.package); }
  catch (error) { return res.status(400).json({ success: false, error: error.message }); }

  try {
    const url = new URL(APTOIDE_API + '/app/get');
    url.searchParams.set('package_name', pkg);
    const data = await aptoideGet(url);
    const app = aptoideApp(data);
    const downloadUrl = app?.file?.path;
    if (!downloadUrl) return res.status(404).json({ success: false, error: 'Aptoide did not return an APK download path.' });

    const parsed = new URL(downloadUrl);
    if (parsed.protocol !== 'https:') return res.status(502).json({ success: false, error: 'Aptoide returned an insecure download URL.' });
    const response = await fetch(parsed, {
      headers: { 'User-Agent': 'DFS-SourceAPI/1.0' },
      signal: AbortSignal.timeout(120000),
      redirect: 'follow'
    });
    const finalUrl = new URL(response.url || parsed.href);
    if (finalUrl.protocol !== 'https:' || !/(^|\\.)aptoide\\.com$|(^|\\.)aptoide\\.net$/i.test(finalUrl.hostname)) {
      response.body?.cancel();
      return res.status(502).json({ success: false, error: 'Aptoide download redirected to an untrusted host.' });
    }
    if (!response.ok || !response.body) {
      response.body?.cancel();
      return res.status(502).json({ success: false, error: 'APK download failed with HTTP ' + response.status });
    }
    const length = Number(response.headers.get('content-length'));
    if (length && length > MAX_APK_BYTES) {
      response.body.cancel();
      return res.status(413).json({ success: false, error: 'APK exceeds the 200 MB download limit.' });
    }

    const name = clean(app?.name || pkg, 100).replace(/[^A-Za-z0-9._ -]/g, '_');
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="' + name + '.apk"');
    res.setHeader('X-DFS-Provider', 'Aptoide');
    let sent = 0;
    const reader = response.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sent += value.byteLength;
        if (sent > MAX_APK_BYTES) {
          await reader.cancel();
          if (!res.headersSent) res.status(413).json({ success: false, error: 'APK exceeds the 200 MB download limit.' });
          else res.destroy(new Error('APK exceeds download limit'));
          return;
        }
        if (!res.write(Buffer.from(value))) await new Promise(resolve => res.once('drain', resolve));
      }
      res.end();
    } catch (error) {
      await reader.cancel().catch(() => {});
      if (!res.headersSent) res.status(502).json({ success: false, error: 'APK transfer failed: ' + clean(error.message) });
      else res.destroy(error);
    }
  } catch (error) {
    return res.status(502).json({ success: false, provider: 'Aptoide', error: 'APK download failed: ' + clean(error.message) });
  }
});

module.exports = router;
