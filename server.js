require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const youtubeRouter = require('./api/v1/youtube');
const apkRouter = require('./api/v1/apk');
const premiumRouter = require('./premium');

const app = express();
const PORT = Number(process.env.PORT) || 6988;

app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map(value => value.trim()) : '*'
}));
app.use(express.json({ limit: '1mb' }));
app.use('/api/', rateLimit({
  windowMs: 60 * 1000,
  limit: 90,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

// Optional bearer auth. Leave DFS_BOT_API_KEY unset for public API routes.
app.use('/api/', (req, res, next) => {
  const expected = String(process.env.DFS_BOT_API_KEY || '');
  if (!expected) return next();
  const header = String(req.headers.authorization || '');
  const supplied = header.startsWith('Bearer ') ? header.slice(7) : '';
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  if (expectedBuffer.length !== suppliedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, suppliedBuffer)) {
    return res.status(401).json({ success: false, error: 'Missing or invalid DFS API bearer token.' });
  }
  next();
});

app.get('/api', (_req, res) => {
  res.json({
    success: true,
    name: 'DFS API',
    version: '1.0.0',
    status: 'online',
    port: PORT,
    endpoints: ['/api/v1/modules', '/api/v1/movies', '/api/v1/youtube', '/api/v1/apk']
  });
});

app.get('/api/v1/modules', (_req, res) => {
  res.json({
    success: true,
    name: 'DFS API',
    total: 7,
    modules: [
      { name: 'AI', endpoint: '/api/v1/ai', status: 'planned' },
      { name: 'Images', endpoint: '/api/v1/image', status: 'planned' },
      { name: 'YouTube', endpoint: '/api/v1/youtube', status: 'active', provider: 'yt-dlp', requires: 'yt-dlp and FFmpeg for audio/merged video' },
      { name: 'Anime', endpoint: '/api/v1/anime', status: 'planned' },
      { name: 'APK', endpoint: '/api/v1/apk', status: 'active', provider: 'Aptoide' },
      { name: 'Text Tools', endpoint: '/api/v1/tools/styletext', status: 'planned' },
      { name: 'Movie Box', endpoint: '/api/v1/movies', status: 'requires_config', provider: 'TMDB', requires: 'TMDB_API_READ_ACCESS_TOKEN' }
    ]
  });
});

app.use('/api/v1/apk', apkRouter);
app.use('/api/v1/youtube', youtubeRouter);

// Premium dashboard routes are served by this backend.
app.use('/premium', premiumRouter);

app.get('/api/v1/movies', async (req, res) => {
  const token = process.env.TMDB_API_READ_ACCESS_TOKEN;
  if (!token) {
    return res.status(503).json({
      success: false,
      code: 'MOVIE_API_NOT_CONFIGURED',
      error: 'Add TMDB_API_READ_ACCESS_TOKEN to the backend environment to enable Movie Box.'
    });
  }

  const { q, id, page = '1', action = 'search' } = req.query || {};
  let path;

  if (id) {
    path = `/movie/${encodeURIComponent(String(id))}?append_to_response=videos`;
  } else if (action === 'trending') {
    path = `/trending/movie/week?page=${encodeURIComponent(String(page))}`;
  } else {
    const query = String(q || '').trim();
    if (query.length < 2) {
      return res.status(400).json({ success: false, error: 'Search query must contain at least 2 characters.' });
    }
    path = `/search/movie?query=${encodeURIComponent(query)}&include_adult=false&page=${encodeURIComponent(String(page))}`;
  }

  try {
    const response = await fetch(`https://api.themoviedb.org/3${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status === 401 ? 502 : response.status).json({
        success: false,
        error: 'The movie provider could not complete the request.',
        providerStatus: response.status
      });
    }

    if (id) {
      const videos = data.videos?.results || [];
      const trailer = videos.find(video => video.site === 'YouTube' && video.type === 'Trailer' && video.official)
        || videos.find(video => video.site === 'YouTube' && video.type === 'Trailer');
      return res.json({
        success: true,
        movie: {
          id: data.id,
          title: data.title,
          overview: data.overview,
          releaseDate: data.release_date,
          rating: data.vote_average,
          runtime: data.runtime,
          poster: data.poster_path ? `https://image.tmdb.org/t/p/w500${data.poster_path}` : null,
          trailerUrl: trailer ? `https://www.youtube.com/watch?v=${trailer.key}` : null
        }
      });
    }

    return res.json({
      success: true,
      page: Number(data.page) || Number(page) || 1,
      totalPages: Number(data.total_pages) || 0,
      totalResults: Number(data.total_results) || 0,
      results: (data.results || []).map(movie => ({
        id: movie.id,
        title: movie.title,
        overview: movie.overview,
        releaseDate: movie.release_date,
        rating: movie.vote_average,
        poster: movie.poster_path ? `https://image.tmdb.org/t/p/w500${movie.poster_path}` : null
      }))
    });
  } catch (error) {
    return res.status(502).json({ success: false, error: 'Movie provider request failed: ' + String(error.message || error).slice(0, 250) });
  }
});

app.use((req, res) => {
  res.status(404).json({ success: false, error: 'Route not found', path: req.path });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`DFS API listening on port ${PORT}`);
});
