'use strict';

const fs = require('node:fs');
const path = require('node:path');
const CACHE_MS = 5 * 60_000;
let cached;
let cachedAt = 0;

async function probe(url, options = {}, validate = () => true) {
  try {
    const response = await fetch(url, { ...options, headers: { Accept: 'application/json', ...(options.headers || {}) }, signal: AbortSignal.timeout(5000) });
    if (!response.ok) return false;
    return validate(await response.json());
  } catch { return false; }
}

async function probeText(url, validate = (text) => Boolean(text)) {
  try {
    const response = await fetch(url, { headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': 'Mozilla/5.0 RedDragonRSA-API/1.0' }, signal: AbortSignal.timeout(6000) });
    if (!response.ok) return false;
    return validate(await response.text());
  } catch { return false; }
}

function sourceExists(relative) {
  return fs.existsSync(path.join(__dirname, relative));
}

async function getModulesStatus() {
  if (cached && Date.now() - cachedAt < CACHE_MS) return cached;
  const fixtureMode = process.env.NODE_ENV === 'test';
  const [animeOk, commonsOk, youtubeOk, apkOk, tmdbOk] = fixtureMode ? [false, false, false, false, false] : await Promise.all([
    probe('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: 'query { Page(page: 1, perPage: 1) { media(type: ANIME, sort: POPULARITY_DESC) { id } } }' }) }, (body) => !body?.errors?.length && Array.isArray(body?.data?.Page?.media) && body.data.Page.media.length > 0),
    probe('https://commons.wikimedia.org/w/api.php?action=query&meta=siteinfo&format=json', { headers: { 'User-Agent': process.env.IMAGE_USER_AGENT || 'RedDragonRSA-API/1.0 (+https://github.com/reddragonrsa/sourceapi)' } }, (body) => Boolean(body?.query?.general)),
    probeText('https://www.youtube.com/results?search_query=music', (html) => html.includes('videoRenderer') || html.includes('ytInitialData')),
    probe('https://ws75.aptoide.com/api/7/apps/search?query=whatsapp&limit=1&lang=en&trusted=true', { headers: { 'User-Agent': 'RedDragonRSA-API/1.0' } }, (body) => body?.info?.status === 'OK' && Array.isArray(body?.datalist?.list) && body.datalist.list.length > 0),
    process.env.TMDB_API_READ_ACCESS_TOKEN ? probe(`https://api.themoviedb.org/3/search/movie?query=${encodeURIComponent('The Matrix')}&page=1`, { headers: { Authorization: `Bearer ${process.env.TMDB_API_READ_ACCESS_TOKEN}` } }, (body) => Array.isArray(body?.results)) : Promise.resolve(false)
  ]);
  const hasHF = Boolean(process.env.HF_TOKEN);
  const hasAIKey = Boolean(process.env.AI_API_KEY || process.env.DFS_BOT_API_KEY);
  const hasYoutube = sourceExists('youtube.js');
  const hasDownloaders = sourceExists('downloaders.js');
  const hasApk = sourceExists('apk.js');
  const hasAutoReply = sourceExists('auto-reply.js');
  const googleConfigured = Boolean(process.env.GOOGLE_CSE_API_KEY && process.env.GOOGLE_CSE_ID);
  const hfState = hasHF && hasAIKey ? 'configured_unverified' : 'requires_config';
  const stateFromProbe = (exists, ok) => !exists ? 'unavailable' : fixtureMode ? 'configured_unverified' : ok ? 'active' : 'provider_error';
  const items = [
    { name: 'AI', endpoint: '/api/v1/ai', status: hfState, description: 'Inference routes require HF_TOKEN and AI_API_KEY. Provider calls are not run as status probes.' },
    { name: 'Auto-reply', endpoint: '/api/v1/auto-reply/reply', status: hasAutoReply ? hfState : 'unavailable', description: hasAutoReply ? 'Separate, stateless AI reply module exists. Live inference requires HF_TOKEN and API credentials; bot auto-reply is opt-in.' : 'Auto-reply route source is absent.' },
    { name: 'Images', endpoint: '/api/v1/images/search', status: googleConfigured ? 'configured_unverified' : 'requires_config', description: `${googleConfigured ? 'Google CSE credentials exist; paid image search is not probed automatically.' : 'Default Google Images search requires GOOGLE_CSE_API_KEY and GOOGLE_CSE_ID.'} Commons compatibility probe: ${fixtureMode ? 'not asserted in fixture tests.' : commonsOk ? 'passed.' : 'failed.'}` },
    { name: 'YouTube', endpoint: '/api/v1/youtube/search', status: stateFromProbe(hasYoutube, youtubeOk), description: fixtureMode ? 'Live search is not asserted by fixture tests.' : youtubeOk ? 'A live YouTube search response contained result payload markers.' : 'YouTube search health request failed or returned no result payload.' },
    { name: 'Downloaders', endpoint: '/api/v1/downloaders', status: !hasDownloaders ? 'unavailable' : process.env.DFS_BOT_API_KEY ? 'configured_unverified' : 'requires_config', description: !hasDownloaders ? 'Downloader routes are not mounted.' : 'Set DFS_BOT_API_KEY for authenticated resolution and relay access; providers remain unverified until a successful resolve test.' },
    { name: 'Anime', endpoint: '/api/v1/anime', status: stateFromProbe(true, animeOk), description: fixtureMode ? 'Live AniList health is not asserted by fixture tests.' : animeOk ? 'AniList GraphQL returned a non-empty anime result.' : 'AniList GraphQL probe failed or returned no titles.' },
    { name: 'APK', endpoint: '/api/v1/apk/search', status: stateFromProbe(hasApk, apkOk), description: fixtureMode ? 'Live Aptoide search is not asserted by fixture tests.' : apkOk ? 'A live Aptoide search returned at least one app.' : 'Aptoide health search failed or returned no apps.' },
    { name: 'Text Tools', endpoint: '/api/v1/tools', status: !hasAIKey ? 'requires_config' : hasHF ? 'configured_unverified' : 'partial', description: 'All routes require AI_API_KEY or DFS_BOT_API_KEY. AI text operations also require HF_TOKEN; extraction and statistics run locally after API auth.' },
    { name: 'Movie Box', endpoint: '/api/v1/movies', status: !process.env.TMDB_API_READ_ACCESS_TOKEN ? 'requires_config' : stateFromProbe(true, tmdbOk), description: !process.env.TMDB_API_READ_ACCESS_TOKEN ? 'Set TMDB_API_READ_ACCESS_TOKEN.' : fixtureMode ? 'Live TMDB search is not asserted by fixture tests.' : tmdbOk ? 'TMDB live movie search returned a results array.' : 'TMDB credentials or live search request failed.' }
  ];
  cached = { success: true, name: 'DFS API', checkedAt: new Date().toISOString(), total: items.length, modules: items };
  cachedAt = Date.now();
  return cached;
}

async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed' });
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json(await getModulesStatus());
}

handler.getModulesStatus = getModulesStatus;
handler.probe = probe;
module.exports = handler;
