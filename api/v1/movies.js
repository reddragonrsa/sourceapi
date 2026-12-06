const TMDB_BASE = 'https://api.themoviedb.org/3';

function getToken() {
  return process.env.TMDB_API_READ_ACCESS_TOKEN || process.env.TMDB_API_KEY || '';
}

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const token = getToken();
  if (!token) {
    return res.status(503).json({
      success: false,
      code: 'MOVIE_API_NOT_CONFIGURED',
      error: 'Movie service is not configured. Add TMDB_API_READ_ACCESS_TOKEN to the backend environment.'
    });
  }

  const { q, page = '1', id, action = 'search' } = req.query || {};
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
    const response = await fetch(`${TMDB_BASE}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json'
      }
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
      const trailer = (data.videos?.results || []).find(video =>
        video.site === 'YouTube' && video.type === 'Trailer' && video.official
      ) || (data.videos?.results || []).find(video =>
        video.site === 'YouTube' && video.type === 'Trailer'
      );
      return res.status(200).json({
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

    return res.status(200).json({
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
  } catch (error) {
    return res.status(502).json({
      success: false,
      error: 'Movie provider is temporarily unavailable.'
    });
  }
};
