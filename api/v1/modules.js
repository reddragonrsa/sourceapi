const modules = [
  { name: 'AI', endpoint: '/api/v1/ai', status: 'planned' },
  { name: 'Images', endpoint: '/api/v1/image', status: 'planned' },
  { name: 'YouTube', endpoint: '/api/v1/youtube', status: 'active', provider: 'yt-dlp', description: 'YouTube metadata, video and audio download; requires yt-dlp and FFmpeg' },
  { name: 'Anime', endpoint: '/api/v1/anime', status: 'planned' },
  { name: 'APK', endpoint: '/api/v1/apk', status: 'active', provider: 'Aptoide', description: 'Search, app details and APK download proxy' },
  { name: 'Text Tools', endpoint: '/api/v1/tools/styletext', status: 'planned' },
  { name: 'Movie Box', endpoint: '/api/v1/movies', status: 'requires_config', provider: 'TMDB', description: 'Movie search, trending titles and trailer metadata; requires TMDB_API_READ_ACCESS_TOKEN' }
];

module.exports = (req, res) => {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }
  res.status(200).json({ success: true, name: 'DFS API', total: modules.length, modules });
};
