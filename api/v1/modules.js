'use strict';

const fs = require('node:fs');
const path = require('node:path');
const CACHE_MS = 60_000;
let cached;
let cachedAt = 0;

async function probe(url, options = {}, validate = () => true) {
  try {
    const response = await fetch(url, { ...options, headers: { Accept: 'application/json', ...(options.headers || {}) }, signal: AbortSignal.timeout(5000) });
    if (!response.ok) return false;
    return validate(await response.json());
  } catch { return false; }
}

function sourceExists(relative) {
  return fs.existsSync(path.join(__dirname, relative));
}

async function getModulesStatus() {
  if (cached && Date.now() - cachedAt < CACHE_MS) return cached;
  const [animeOk, imagesOk, tmdbOk] = await Promise.all([
    probe('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: 'query { Page(page: 1, perPage: 1) { media(type: ANIME, sort: POPULARITY_DESC) { id } } }' }) }, (body) => !body?.errors?.length && Array.isArray(body?.data?.Page?.media)),
    probe('https://commons.wikimedia.org/w/api.php?action=query&meta=siteinfo&format=json', { headers: { 'User-Agent': process.env.IMAGE_USER_AGENT || 'RedDragonRSA-API/1.0 (+https://github.com/reddragonrsa/sourceapi)' } }, (body) => Boolean(body?.query?.general)),
    process.env.TMDB_API_READ_ACCESS_TOKEN ? probe('https://api.themoviedb.org/3/configuration', { headers: { Authorization: `Bearer ${process.env.TMDB_API_READ_ACCESS_TOKEN}` } }, (body) => Boolean(body?.images && Array.isArray(body?.change_keys))) : Promise.resolve(false)
  ]);
  const hasHF = Boolean(process.env.HF_TOKEN);
  const hasAIKey = Boolean(process.env.AI_API_KEY);
  const hasYoutube = sourceExists('youtube.js');
  const hasYoutubeInspect = sourceExists('download/inspect.js');
  const hasApk = sourceExists('apk.js');
  const hfState = hasHF && hasAIKey ? 'configured_unverified' : 'requires_config';
  const items = [
    { name: 'AI', endpoint: '/api/v1/ai', status: hfState, description: 'Inference routes require HF_TOKEN and AI_API_KEY. Provider calls are not run as status probes.' },
    { name: 'Images', endpoint: '/api/v1/images', status: imagesOk ? 'partial' : 'unavailable', description: imagesOk ? 'Wikimedia Commons search and metadata probe passed; generated images require configured HF inference.' : 'Wikimedia Commons probe failed.' },
    { name: 'YouTube', endpoint: '/api/v1/youtube', status: hasYoutube ? 'configured_unverified' : hasYoutubeInspect ? 'partial' : 'unavailable', description: hasYoutube ? 'Route source exists; endpoint test required.' : hasYoutubeInspect ? 'Existing metadata-inspection route is available at /api/v1/youtube/inspect; the main YouTube router is absent.' : 'YouTube route source is absent from this branch.' },
    { name: 'Anime', endpoint: '/api/v1/anime', status: animeOk ? 'active' : 'unavailable', description: animeOk ? 'AniList GraphQL reachability probe passed.' : 'AniList GraphQL probe failed.' },
    { name: 'APK', endpoint: '/api/v1/apk', status: hasApk ? 'configured_unverified' : 'unavailable', description: hasApk ? 'APK route source exists; endpoint test required.' : 'APK/Aptoide route source is absent from this branch; no migration code was modified.' },
    { name: 'Text Tools', endpoint: '/api/v1/tools', status: hasHF && hasAIKey ? 'configured_unverified' : 'partial', description: 'Extraction and statistics are local; AI text tasks require HF_TOKEN and AI_API_KEY.' },
    { name: 'Movie Box', endpoint: '/api/v1/movies', status: !process.env.TMDB_API_READ_ACCESS_TOKEN ? 'requires_config' : tmdbOk ? 'active' : 'provider_error', description: !process.env.TMDB_API_READ_ACCESS_TOKEN ? 'Set TMDB_API_READ_ACCESS_TOKEN.' : tmdbOk ? 'TMDB configuration probe passed.' : 'TMDB credentials or provider request failed.' }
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
