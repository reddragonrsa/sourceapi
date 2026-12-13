'use strict';

function getModules() {
  const botAuthConfigured = Boolean(process.env.DFS_BOT_API_TOKEN);
  const hfToken = Boolean(process.env.HF_TOKEN || process.env.HUGGINGFACEHUB_API_TOKEN);
  const aiConfigured = hfToken && Boolean(process.env.HF_CHAT_MODEL);
  const imageGenerationConfigured = hfToken && Boolean(process.env.HF_IMAGE_ENDPOINT_URL);
  const googleImageConfigured = Boolean(process.env.GOOGLE_CSE_API_KEY && process.env.GOOGLE_CSE_ID && botAuthConfigured);
  const movieConfigured = Boolean(process.env.TMDB_API_READ_ACCESS_TOKEN);
  const youtubeSearchConfigured = Boolean(process.env.YOUTUBE_DATA_API_KEY && botAuthConfigured);
  const musicProviders = {
    audius: { status: 'implemented', configured: true, credentialsRequired: false },
    soundcloud: { status: process.env.SOUNDCLOUD_CLIENT_ID && process.env.SOUNDCLOUD_CLIENT_SECRET ? 'configured' : 'requires_config', configured: Boolean(process.env.SOUNDCLOUD_CLIENT_ID && process.env.SOUNDCLOUD_CLIENT_SECRET), credentialsRequired: true },
    jamendo: { status: process.env.JAMENDO_CLIENT_ID ? 'configured' : 'requires_config', configured: Boolean(process.env.JAMENDO_CLIENT_ID), credentialsRequired: true },
    spotify: { status: process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET ? 'configured' : 'requires_config', configured: Boolean(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET), credentialsRequired: true },
    applemusic: { status: process.env.APPLE_MUSIC_DEVELOPER_TOKEN ? 'configured' : 'requires_config', configured: Boolean(process.env.APPLE_MUSIC_DEVELOPER_TOKEN), credentialsRequired: true }
  };

  return [
    { name: 'Downloaders', endpoint: '/api/v1/download/inspect', status: 'inspection_only', configured: true, verification: 'not_checked_by_registry', features: { platforms: ['youtube', 'tiktok', 'instagram', 'facebook', 'x', 'pinterest', 'reddit'], urlInspection: true, mediaDownload: false } },
    { name: 'YouTube', endpoint: '/api/v1/youtube', status: 'inspection_only', configured: true, verification: 'not_checked_by_registry', features: { urlInspection: true, mediaDownload: false, metadataSearchConfigured: youtubeSearchConfigured, searchCredentialsRequired: true } },
    { name: 'Socials', endpoint: '/api/v1/download/inspect', status: 'inspection_only', configured: true, verification: 'not_checked_by_registry', features: { platforms: ['tiktok', 'instagram', 'facebook', 'x', 'pinterest', 'reddit'], urlInspection: true, mediaDownload: false } },
    { name: 'Movie Box', endpoint: '/api/v1/movies', status: movieConfigured ? 'configured' : 'requires_config', configured: movieConfigured, verification: 'not_checked_by_registry', features: { movies: true, series: true, popularityLists: true, provider: 'TMDB', credentialsRequired: true } },
    { name: 'Anime', endpoint: '/api/v1/anime/trending', status: 'implemented', configured: true, verification: 'not_checked_by_registry', features: { search: true, details: true, trending: true, provider: 'AniList' } },
    { name: 'Images', endpoint: '/api/v1/images/search', status: 'implemented', configured: true, verification: 'not_checked_by_registry', features: { search: true, random: true, source: 'Wikimedia Commons', generationConfigured: imageGenerationConfigured, generationStatus: imageGenerationConfigured ? 'configured' : 'requires_config' } },
    { name: 'Google Images', endpoint: '/api/v1/bot/images/search', status: googleImageConfigured ? 'configured' : 'requires_config', configured: googleImageConfigured, auth: 'bearer', verification: 'not_checked_by_registry', features: { search: true, credentialsRequired: true, apiSunset: '2027-01-01', provider: 'Google Custom Search JSON API' } },
    { name: 'AI', endpoint: '/api/v1/ai/chat', status: aiConfigured ? 'configured' : 'requires_config', configured: aiConfigured, verification: 'not_checked_by_registry', features: { chat: true, credentialsRequired: true, provider: 'Hugging Face Inference Providers' } },
    { name: 'Music', endpoint: '/api/v1/bot/music/search', status: botAuthConfigured ? 'configured' : 'requires_config', configured: botAuthConfigured, auth: 'bearer', verification: 'not_checked_by_registry', providers: musicProviders },
    { name: 'Bot Services', endpoint: '/api/v1/bot', status: botAuthConfigured ? 'configured' : 'requires_config', configured: botAuthConfigured, auth: 'bearer', verification: 'not_checked_by_registry', features: { weather: true, bible: true, clips: true, tts: true, animeImage: true, countryConfigured: Boolean(process.env.REST_COUNTRIES_API_KEY), upload: true } },
    { name: 'Text Tools', endpoint: '/api/v1/tools/styletext', status: 'implemented', configured: true, verification: 'not_checked_by_registry', features: { styleText: true, qr: true } }
  ];
}

module.exports = { getModules };
