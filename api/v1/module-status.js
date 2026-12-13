'use strict';
const fs = require('node:fs');
const path = require('node:path');

function routeExists(name) { return fs.existsSync(path.join(__dirname, `${name}.js`)); }
function getModules() {
  const apkInstalled = routeExists('apk');
  const youtubeInstalled = routeExists('youtube');
  const movieConfigured = Boolean(process.env.TMDB_API_READ_ACCESS_TOKEN);
  const aiConfigured = Boolean((process.env.HF_TOKEN || process.env.HUGGINGFACEHUB_API_TOKEN) && process.env.HF_CHAT_MODEL);
  const imageSearchConfigured = true;
  const googleImageConfigured = Boolean(process.env.GOOGLE_CSE_API_KEY && process.env.GOOGLE_CSE_ID && process.env.DFS_BOT_API_TOKEN);
  const imageGenerationConfigured = Boolean((process.env.HF_TOKEN || process.env.HUGGINGFACEHUB_API_TOKEN) && process.env.HF_IMAGE_ENDPOINT_URL);
  return [
    { name: 'AI', endpoint: '/api/v1/ai/chat', status: aiConfigured ? 'active' : 'requires_config', configured: aiConfigured },
    { name: 'Images', endpoint: '/api/v1/images/search', status: imageSearchConfigured ? 'active' : 'unavailable', configured: imageSearchConfigured, features: { search: true, source: 'Wikimedia Commons', generation: imageGenerationConfigured } },
    { name: 'Google Images', endpoint: '/api/v1/bot/images/search', status: googleImageConfigured ? 'active_until_2027-01-01' : 'requires_config', configured: googleImageConfigured, features: { search: googleImageConfigured, apiSunset: '2027-01-01' } },
    { name: 'Bot Provider API', endpoint: '/api/v1/bot', status: process.env.DFS_BOT_API_TOKEN ? 'active' : 'requires_config', configured: Boolean(process.env.DFS_BOT_API_TOKEN) },
    { name: 'YouTube', endpoint: youtubeInstalled ? '/api/v1/youtube' : '/api/v1/download/inspect', status: youtubeInstalled ? 'active' : 'inspection_only', configured: youtubeInstalled },
    { name: 'Anime', endpoint: '/api/v1/anime/trending', status: 'active', configured: true },
    { name: 'APK', endpoint: '/api/v1/apk/search', status: apkInstalled ? 'active' : 'not_installed', configured: apkInstalled, migrationProtected: true },
    { name: 'Text Tools', endpoint: '/api/v1/tools/styletext', status: 'active', configured: true },
    { name: 'Movie Box', endpoint: '/api/v1/movies', status: movieConfigured ? 'active' : 'requires_config', configured: movieConfigured, features: { movies: true, series: true, popularityLists: true } }
  ];
}

module.exports = { getModules };
