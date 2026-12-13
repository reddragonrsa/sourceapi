'use strict';

const express = require('express');
const { randomUUID } = require('node:crypto');
const dns = require('node:dns/promises');
const net = require('node:net');

const router = express.Router();
const SEARCH_TIMEOUT_MS = 12_000;
const PROVIDER_TIMEOUT_MS = 30_000;
const MEDIA_TIMEOUT_MS = 60_000;
const MEDIA_TOKEN_TTL_MS = 2 * 60_000;
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const resolvedMedia = new Map();
const SEARCH_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const VIDEO_PROVIDERS = {
  ytv1: [
    { name: 'Siputzx', url: 'https://api.siputzx.my.id/api/d/ytmp4' },
    { name: 'BTCH', url: 'https://btch.us.kg/download/ytdl' },
    { name: 'OmegaTech', url: 'https://omegatech-api.dixonomega.tech/downloader/all' }
  ],
  ytv2: [
    { name: 'BTCH', url: 'https://btch.us.kg/download/ytdl' },
    { name: 'Siputzx', url: 'https://api.siputzx.my.id/api/d/ytmp4' },
    { name: 'OmegaTech', url: 'https://omegatech-api.dixonomega.tech/downloader/all' }
  ]
};
const AUDIO_PROVIDERS = [
  { name: 'Siputzx', url: 'https://api.siputzx.my.id/api/d/ytmp3' },
  { name: 'OmegaTech', url: 'https://omegatech-api.dixonomega.tech/downloader/all' }
];
const VIDEO_KEYS = new Set(['video', 'videourl', 'download', 'downloadurl', 'downloadlink', 'mp4', 'hd', 'sd', 'url', 'link', 'directurl']);
const BAD_KEYS = /thumb|thumbnail|image|avatar|preview|cover|poster|channel|profile/i;

function extractJson(source, marker) {
  const start = source.indexOf(marker);
  if (start < 0) return null;
  const open = source.indexOf('{', start + marker.length);
  if (open < 0) return null;
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) {
      try { return JSON.parse(source.slice(open, index + 1)); } catch { return null; }
    }
  }
  return null;
}

function textOf(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value?.runs)) return value.runs.map((run) => run.text || '').join('');
  return value?.simpleText || '';
}

function findVideoRenderers(value, results = []) {
  if (!value || typeof value !== 'object') return results;
  if (value.videoRenderer?.videoId) results.push(value.videoRenderer);
  for (const child of Object.values(value)) findVideoRenderers(child, results);
  return results;
}

function parseSearchResults(html) {
  const initial = extractJson(html, 'ytInitialData');
  const videos = findVideoRenderers(initial || {}).map((video) => ({
    videoId: video.videoId,
    url: `https://www.youtube.com/watch?v=${video.videoId}`,
    title: textOf(video.title),
    author: textOf(video.ownerText || video.longBylineText),
    duration: textOf(video.lengthText),
    thumbnail: video.thumbnail?.thumbnails?.at(-1)?.url || null
  })).filter((video) => video.title && video.url);
  return [...new Map(videos.map((video) => [video.videoId, video])).values()].slice(0, 10);
}

function validYoutubeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtu.be'].includes(url.hostname) && /\/(?:watch|shorts|live|embed)?|^\//.test(url.pathname);
  } catch { return false; }
}

function findDownloadUrl(data) {
  const candidates = [];
  const seen = new Set();
  function walk(value, key = '', depth = 0) {
    if (depth > 10 || value == null) return;
    if (typeof value === 'string') {
      if (/^https?:\/\//i.test(value) && !BAD_KEYS.test(key) && !seen.has(value)) {
        seen.add(value);
        const normalized = key.toLowerCase().replace(/[^a-z]/g, '');
        candidates.push({ url: value, score: VIDEO_KEYS.has(normalized) ? 10 : 0 });
      }
      return;
    }
    if (Array.isArray(value)) return value.forEach((item) => walk(item, key, depth + 1));
    if (typeof value === 'object') for (const [childKey, child] of Object.entries(value)) if (!BAD_KEYS.test(childKey)) walk(child, childKey, depth + 1);
  }
  walk(data);
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.url || null;
}

function findTitle(data, depth = 0) {
  if (!data || typeof data !== 'object' || depth > 8) return '';
  for (const key of ['title', 'videoTitle', 'video_title', 'name']) if (typeof data[key] === 'string' && data[key].trim()) return data[key].trim();
  for (const key of ['data', 'result', 'video', 'media', 'metadata']) {
    const title = findTitle(data[key], depth + 1);
    if (title) return title;
  }
  return '';
}

async function fetchJson(url, timeout) {
  const response = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 RedDragonRSA-API/1.0' }, signal: AbortSignal.timeout(timeout) });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body || typeof body !== 'object' || body.success === false || body.status === false || body.error) throw new Error(`Provider returned HTTP ${response.status || 502}.`);
  return body;
}

async function searchYouTube(query) {
  const url = new URL('https://www.youtube.com/results');
  url.searchParams.set('search_query', query);
  const response = await fetch(url, { headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': SEARCH_UA }, signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error('YouTube search is temporarily unavailable.');
  const html = await response.text();
  const videos = parseSearchResults(html);
  if (!videos.length && /consent\.youtube\.com/i.test(html)) throw new Error('YouTube search requires consent.');
  return videos;
}

async function resolveDownload(url, format, providerOrder) {
  const failures = [];
  for (const provider of providerOrder) {
    try {
      const endpoint = new URL(provider.url);
      endpoint.searchParams.set('url', url);
      const data = await fetchJson(endpoint, PROVIDER_TIMEOUT_MS);
      const downloadUrl = findDownloadUrl(data);
      if (!downloadUrl) throw new Error('Provider returned no media URL.');
      return { success: true, title: findTitle(data) || 'YouTube media', format, provider: provider.name, downloadUrl };
    } catch (error) {
      failures.push(`${provider.name}: ${String(error.message || error).slice(0, 120)}`);
    }
  }
  const error = new Error(`All YouTube providers failed. ${failures.join(' | ')}`.slice(0, 600));
  error.status = 502;
  throw error;
}

async function resolveForDownloader(url, format = 'video', providerKey = 'ytv1') {
  const providerOrder = format === 'audio' ? AUDIO_PROVIDERS : (VIDEO_PROVIDERS[providerKey] || VIDEO_PROVIDERS.ytv1);
  const resolved = await resolveDownload(url, format, providerOrder);
  const token = createMediaToken(resolved);
  return { success: true, title: resolved.title, format: resolved.format, provider: resolved.provider, downloadUrl: `/api/v1/youtube/media/${token}`, expiresInSeconds: 120 };
}

function isPublicAddress(address, family) {
  if (family === 4) {
    const octets = address.split('.').map(Number);
    if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
    const [a, b] = octets;
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 168)) ||
      (a === 198 && (b === 18 || b === 19 || b === 51)) ||
      (a === 203 && b === 0) || (a === 100 && b >= 64 && b <= 127));
  }
  const normalized = address.toLowerCase();
  return (normalized.startsWith('2') || normalized.startsWith('3')) &&
    !/^2001:(?:0|db8)(?::|$)/i.test(normalized);
}

async function validateMediaUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Media resolver returned an invalid URL.'); }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol !== 'https:' || url.username || url.password || net.isIP(hostname) ||
      hostname === 'localhost' || /\.(?:local|internal|localhost)$/i.test(hostname)) {
    throw new Error('Media resolver returned a disallowed destination.');
  }
  const addresses = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((item) => !isPublicAddress(item.address, item.family))) {
    throw new Error('Media resolver returned a non-public destination.');
  }
  return url;
}

function createMediaToken(resolved) {
  const now = Date.now();
  for (const [key, entry] of resolvedMedia) if (entry.expiresAt <= now) resolvedMedia.delete(key);
  while (resolvedMedia.size >= 100) resolvedMedia.delete(resolvedMedia.keys().next().value);
  const token = randomUUID();
  resolvedMedia.set(token, { ...resolved, expiresAt: now + MEDIA_TOKEN_TTL_MS });
  return token;
}

async function readMedia(response, maxBytes) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error('Media exceeds the download size limit.');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Media provider returned an empty response.');
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); throw new Error('Media exceeds the download size limit.'); }
    chunks.push(Buffer.from(value));
  }
  if (!size) throw new Error('Media provider returned an empty response.');
  return Buffer.concat(chunks, size);
}

router.get('/search', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (query.length < 2 || query.length > 120) return res.status(400).json({ success: false, error: { code: 'INVALID_QUERY', message: 'q must contain 2 to 120 characters.' } });
  try { return res.json({ success: true, results: await searchYouTube(query) }); }
  catch (error) { return res.status(error.status || 502).json({ success: false, error: { code: 'YOUTUBE_SEARCH_FAILED', message: error.message || 'YouTube search failed.' } }); }
});

router.get('/media/:token', async (req, res) => {
  const entry = resolvedMedia.get(req.params.token);
  if (!entry || entry.expiresAt <= Date.now()) {
    resolvedMedia.delete(req.params.token);
    return res.status(404).json({ success: false, error: { code: 'MEDIA_TOKEN_EXPIRED', message: 'The DFS media link expired. Request a new download.' } });
  }
  try {
    const url = await validateMediaUrl(entry.downloadUrl);
    const response = await fetch(url, {
      headers: { Accept: entry.format === 'audio' ? 'audio/*,application/octet-stream' : 'video/*,application/octet-stream', 'User-Agent': 'Mozilla/5.0 RedDragonRSA-API/1.0' },
      signal: AbortSignal.timeout(MEDIA_TIMEOUT_MS), redirect: 'error'
    });
    const mime = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const validMime = entry.format === 'audio'
      ? mime.startsWith('audio/') || mime === 'application/octet-stream'
      : mime.startsWith('video/') || mime === 'application/octet-stream';
    if (!response.ok || !validMime) return res.status(502).json({ success: false, error: { code: 'YOUTUBE_MEDIA_INVALID', message: 'The media provider returned an invalid audio or video response.' } });
    const buffer = await readMedia(response, entry.format === 'audio' ? MAX_AUDIO_BYTES : MAX_VIDEO_BYTES);
    res.set('Content-Type', mime);
    res.set('Content-Length', String(buffer.length));
    res.set('Cache-Control', 'no-store');
    res.set('X-DFS-Media-Provider', entry.provider);
    return res.send(buffer);
  } catch (error) {
    const code = /size limit/i.test(error.message) ? 'MEDIA_TOO_LARGE' : 'YOUTUBE_MEDIA_FAILED';
    return res.status(502).json({ success: false, error: { code, message: code === 'MEDIA_TOO_LARGE' ? error.message : 'DFS could not relay the resolved media.' } });
  }
});

router.get('/download', async (req, res) => {
  const url = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  const format = req.query.format === 'audio' ? 'audio' : 'video';
  if (!validYoutubeUrl(url)) return res.status(400).json({ success: false, error: { code: 'INVALID_URL', message: 'url must be a valid HTTPS YouTube watch, shorts, live, embed or youtu.be URL.' } });
  try { return res.json(await resolveForDownloader(url, format, req.query.provider)); }
  catch (error) { return res.status(error.status || 502).json({ success: false, error: { code: 'YOUTUBE_DOWNLOAD_FAILED', message: error.message || 'YouTube download failed.' } }); }
});

router.searchYouTube = searchYouTube;
router.parseSearchResults = parseSearchResults;
router.resolveDownload = resolveDownload;
router.validYoutubeUrl = validYoutubeUrl;
router.resolveForDownloader = resolveForDownloader;
module.exports = router;
