require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const youtubeRouter = require('./api/v1/youtube');
const apkRouter = require('./api/v1/apk');
const premiumRouter = require('./premium');

const app = express();
const PORT = Number(process.env.PORT) || 6988;
const TMDB_BASE = 'https://api.themoviedb.org/3';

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

app.get('/api', (_req, res) => {
  res.json({
    success: true,
    name: 'DFS API',
    version: '1.0.0',
    status: 'online',
    port: PORT,
    endpoints: ['/api/v1/modules', '/api/v1/movies', '/api/v1/youtube']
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
      { name: 'YouTube', endpoint: '/api/v1/youtube', status: 'active' },
      { name: 'Anime', endpoint: '/api/v1/anime', status: 'planned' },
      { name: 'APK', endpoint: '/api/v1/apk', status: 'active' },
      { name: 'Text Tools', endpoint: '/api/v1/tools/styletext', status: 'planned' },
      { name: 'Movie Box', endpoint: '/api/v1/movies', status: 'active' }
    ]
  });
});

app.use('/api/v1/apk', apkRouter);
app.use('/api/v1/youtube', youtubeRouter);

// Private owner dashboard. Keep this before the generic 404 handler.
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

  const { q, id, page = '1', action = 'search' } = req.query;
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
    let upstream;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        upstream = await fetch(TMDB_BASE + path, {
          headers: { Authorization: "Bearer " + token, Accept: "application/json" },
          signal: AbortSignal.timeout(20000)
        });
        break;
      } catch (error) {
        if (attempt === 2) throw error;
        console.error("TMDB request failed; retrying:", error.cause?.code || error.message);
      }
    }
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return res.status(upstream.status === 401 ? 502 : upstream.status).json({
        success: false,
        error: 'The movie provider could not complete the request.',
        providerStatus: upstream.status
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
          genres: (data.genres || []).map(genre => genre.name),
          posterPath: data.poster_path,
          backdropPath: data.backdrop_path,
          trailerKey: trailer?.key || null
        }
      });
    }

    return res.json({
      success: true,
      page: data.page || 1,
      totalPages: data.total_pages || 0,
      results: (data.results || []).map(movie => ({
        id: movie.id,
        title: movie.title,
        overview: movie.overview,
        releaseDate: movie.release_date,
        rating: movie.vote_average,
        posterPath: movie.poster_path,
        backdropPath: movie.backdrop_path
      }))
    });
  } catch (_error) {
    console.error('TMDB ERROR:', _error);
    return res.status(502).json({ success: false, error: 'Movie provider is temporarily unavailable.' });
  }
});

app.use((req, res) => {
  res.status(404).json({ success: false, error: 'Endpoint not found', path: req.path });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`DFS API listening on port ${PORT}`);
});
