'use strict';

const TMDB_BASE = 'https://api.themoviedb.org/3';

function value(input, fallback = '') {
  return typeof input === 'string' ? input : fallback;
}

function pageValue(input) {
  const raw = value(input, '1');
  if (!/^\d+$/.test(raw)) return null;
  const page = Number(raw);
  return Number.isInteger(page) && page >= 1 && page <= 500 ? page : null;
}

function mapTitle(item, type) {
  const title = type === 'tv' ? item.name : item.title;
  return {
    id: item.id,
    title: title || null,
    name: title || null,
    overview: item.overview || '',
    releaseDate: type === 'tv' ? item.first_air_date || null : item.release_date || null,
    rating: item.vote_average ?? null,
    posterPath: item.poster_path || null,
    backdropPath: item.backdrop_path || null,
    mediaType: type
  };
}

async function moviesHandler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed' });
  const token = process.env.TMDB_API_READ_ACCESS_TOKEN;
  if (!token) return res.status(503).json({ success: false, code: 'MOVIE_API_NOT_CONFIGURED', error: 'Movie service is not configured. Add TMDB_API_READ_ACCESS_TOKEN to the backend environment.' });

  const query = req.query || {};
  const action = value(query.action, 'search');
  const requestedType = value(query.type, 'movie');
  const type = action === 'trending' && requestedType === 'all' ? 'all' : requestedType;
  if (!['movie', 'tv', 'all'].includes(type) || (type === 'all' && action !== 'trending')) {
    return res.status(400).json({ success: false, code: 'INVALID_TYPE', error: 'type must be movie or tv; trending also accepts all.' });
  }
  const page = pageValue(query.page);
  if (!page) return res.status(400).json({ success: false, code: 'INVALID_PAGE', error: 'page must be an integer from 1 to 500.' });

  const id = value(query.id);
  let path;
  if (id) {
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) < 1) return res.status(400).json({ success: false, code: 'INVALID_ID', error: 'id must be a positive integer.' });
    if (type === 'all') return res.status(400).json({ success: false, code: 'INVALID_TYPE', error: 'Use type=movie or type=tv for details.' });
    path = `/${type}/${id}?append_to_response=videos`;
  } else if (action === 'popular') {
    if (type === 'all') return res.status(400).json({ success: false, code: 'INVALID_TYPE', error: 'Popular lists support type=movie or type=tv.' });
    path = `/${type}/popular?page=${page}`;
  } else if (action === 'trending') {
    const period = value(query.period, 'week');
    if (!['day', 'week'].includes(period)) return res.status(400).json({ success: false, code: 'INVALID_PERIOD', error: 'period must be day or week.' });
    path = `/trending/${type}/${period}?page=${page}`;
  } else if (action === 'search') {
    if (type === 'all') return res.status(400).json({ success: false, code: 'INVALID_TYPE', error: 'Search supports type=movie or type=tv.' });
    const q = value(query.q).trim();
    if (q.length < 2 || q.length > 120) return res.status(400).json({ success: false, code: 'INVALID_QUERY', error: 'Search query must contain 2 to 120 characters.' });
    path = `/search/${type}?query=${encodeURIComponent(q)}&include_adult=false&page=${page}`;
  } else {
    return res.status(400).json({ success: false, code: 'INVALID_ACTION', error: 'action must be search, popular or trending.' });
  }

  try {
    let response;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        response = await fetch(`${TMDB_BASE}${path}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          signal: AbortSignal.timeout(20_000)
        });
        break;
      } catch (error) {
        if (attempt === 2) throw error;
        console.warn('[movies] TMDB request failed; retrying', { name: error?.name });
      }
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return res.status(response.status === 401 ? 502 : response.status).json({ success: false, error: 'The movie provider could not complete the request.', providerStatus: response.status });

    if (id) {
      const entity = type === 'tv' ? 'series' : 'movie';
      const videos = data.videos?.results || [];
      const trailer = videos.find((v) => v.site === 'YouTube' && v.type === 'Trailer' && v.official) || videos.find((v) => v.site === 'YouTube' && v.type === 'Trailer');
      return res.json({ success: true, [entity]: {
        ...mapTitle(data, type),
        runtime: type === 'tv' ? data.episode_run_time?.[0] || null : data.runtime || null,
        genres: (data.genres || []).map((genre) => genre.name),
        seasons: type === 'tv' ? data.number_of_seasons || 0 : undefined,
        episodes: type === 'tv' ? data.number_of_episodes || 0 : undefined,
        trailerKey: trailer?.key || null
      } });
    }

    return res.json({
      success: true,
      source: 'TMDB',
      ranking: action === 'trending' ? 'TMDB trending score, not verified view counts' : action === 'popular' ? 'TMDB popularity ranking' : undefined,
      page: data.page || page,
      totalPages: data.total_pages || 0,
      results: (data.results || []).map((item) => mapTitle(item, item.media_type === 'tv' || type === 'tv' ? 'tv' : 'movie'))
    });
  } catch (_error) {
    console.warn('[movies] TMDB request failed');
    return res.status(502).json({ success: false, error: 'Movie provider is temporarily unavailable.' });
  }
}

module.exports = moviesHandler;
