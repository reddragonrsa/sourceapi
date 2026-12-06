const modules = [
  { name: 'AI', endpoint: '/api/v1/ai', status: 'planned' },
  { name: 'Images', endpoint: '/api/v1/image', status: 'planned' },
  { name: 'YouTube', endpoint: '/api/v1/youtube', status: 'planned' },
  { name: 'Anime', endpoint: '/api/v1/anime', status: 'planned' },
  { name: 'APK', endpoint: '/api/v1/apk', status: 'planned' },
  { name: 'Text Tools', endpoint: '/api/v1/tools/styletext', status: 'planned' },
  { name: 'Movie Box', endpoint: '/api/v1/movies', status: 'requires_config', description: 'Movie search, trending titles and trailer metadata via TMDB' }
];

module.exports = (req, res) => {
  if (req.method !== 'GET') {
    return res.status(405).json({
      success: false,
      error: 'Method not allowed'
    });
  }

  res.status(200).json({
    success: true,
    name: 'DFS API',
    total: modules.length,
    modules
  });
};
