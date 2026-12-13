'use strict';
const TMDB_BASE = 'https://api.themoviedb.org/3';
function safePage(value) { const page = Number(value || 1); return Number.isInteger(page) && page >= 1 ? Math.min(page, 500) : 1; }
function normalize(item, type) {
  const mediaType = item.media_type || type;
  return { id: item.id, mediaType, title: item.title || item.name || 'Untitled', overview: item.overview || '', releaseDate: item.release_date || item.first_air_date || null, rating: item.vote_average ?? null, popularity: item.popularity ?? null, voteCount: item.vote_count ?? null, posterPath: item.poster_path || null, backdropPath: item.backdrop_path || null };
}
async function tmdb(path, token) {
  const response = await fetch(`${TMDB_BASE}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { const error = new Error('TMDB request failed'); error.status = response.status; throw error; }
  return data;
}
module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed' });
  const token = process.env.TMDB_API_READ_ACCESS_TOKEN;
  if (!token) return res.status(503).json({ success: false, code: 'MOVIE_API_NOT_CONFIGURED', error: 'Movie service is not configured. Add TMDB_API_READ_ACCESS_TOKEN to the backend environment.' });
  const query = req.query || {};
  const action = String(query.action || 'search').toLowerCase();
  const type = ['movie', 'tv', 'all'].includes(String(query.type || '').toLowerCase()) ? String(query.type || 'movie').toLowerCase() : 'movie';
  const page = safePage(query.page);
  const includeAdult = String(query.includeAdult || 'false') === 'true';
  try {
    if (query.id) {
      const detailType = type === 'tv' ? 'tv' : 'movie';
      const data = await tmdb(`/${detailType}/${encodeURIComponent(String(query.id))}?append_to_response=videos`, token);
      const videos = data.videos?.results || [];
      const trailer = videos.find(video => video.site === 'YouTube' && video.type === 'Trailer' && video.official) || videos.find(video => video.site === 'YouTube' && video.type === 'Trailer');
      return res.json({ success: true, mediaType: detailType, movie: { id: data.id, mediaType: detailType, title: data.title || data.name, overview: data.overview || '', releaseDate: data.release_date || data.first_air_date || null, rating: data.vote_average ?? null, popularity: data.popularity ?? null, voteCount: data.vote_count ?? null, runtime: data.runtime || data.episode_run_time?.[0] || null, genres: (data.genres || []).map(genre => genre.name), posterPath: data.poster_path || null, backdropPath: data.backdrop_path || null, trailerKey: trailer?.key || null, numberOfSeasons: data.number_of_seasons || null, numberOfEpisodes: data.number_of_episodes || null } });
    }
    let items = [];
    let metadata = { rankingBasis: null };
    if (action === 'trending') {
      const data = await tmdb(`/trending/${type}/week?page=${page}`, token);
      items = (data.results || []).map(item => normalize(item, type === 'all' ? item.media_type : type));
      metadata = { window: 'week', rankingBasis: 'TMDB trending score' };
    } else if (action === 'popular' || action === 'most-watched') {
      const types = type === 'all' ? ['movie', 'tv'] : [type];
      const pages = await Promise.all(types.map(mediaType => tmdb(`/${mediaType}/popular?page=${page}`, token)));
      items = pages.flatMap((data, index) => (data.results || []).map(item => normalize(item, types[index])));
      items.sort((a, b) => Number(b.popularity || 0) - Number(a.popularity || 0));
      metadata = { rankingBasis: 'TMDB popularity score; not verified view counts', label: 'Popular titles' };
    } else {
      const q = String(query.q || '').trim();
      if (q.length < 2 || q.length > 120) return res.status(400).json({ success: false, error: 'Search query must be 2–120 characters.' });
      if (type === 'all') {
        const data = await tmdb(`/search/multi?query=${encodeURIComponent(q)}&include_adult=${includeAdult}&page=${page}`, token);
        items = (data.results || []).filter(item => ['movie', 'tv'].includes(item.media_type)).map(item => normalize(item, item.media_type));
      } else {
        const data = await tmdb(`/search/${type}?query=${encodeURIComponent(q)}&include_adult=${includeAdult}&page=${page}`, token);
        items = (data.results || []).map(item => normalize(item, type));
      }
    }
    return res.json({ success: true, action, type, page, results: items, ...metadata });
  } catch (error) {
    console.error('TMDB request failed:', error?.status || error?.name || 'request error');
    return res.status(502).json({ success: false, error: 'Movie provider is temporarily unavailable.', providerStatus: error?.status || null });
  }
};
