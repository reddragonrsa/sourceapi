'use strict';
const express = require('express');
const router = express.Router();
const ANILIST = 'https://graphql.anilist.co';

const FIELDS = 'id title { romaji english native } coverImage { large medium } bannerImage description(asHtml: false) episodes status averageScore genres format startDate { year } seasonYear';
const QUERIES = {
  search: `query ($search: String) { Page(page: 1, perPage: 24) { media(search: $search, type: ANIME, sort: SEARCH_MATCH) { ${FIELDS} } } }`,
  trending: `query { Page(page: 1, perPage: 24) { media(type: ANIME, sort: TRENDING_DESC) { ${FIELDS} } } }`,
  info: `query ($id: Int, $search: String) { Media(id: $id, search: $search, type: ANIME) { ${FIELDS} } }`
};

async function queryAniList(query, variables = {}) {
  const response = await fetch(ANILIST, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'RedDragon-API/1.0' },
    body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(12_000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.errors?.length) throw new Error('Anime provider request failed');
  return data.data;
}

function normalize(item) {
  if (!item) return null;
  return {
    id: item.id,
    title: item.title?.english || item.title?.romaji || item.title?.native || 'Untitled',
    titles: item.title || {},
    coverImage: item.coverImage?.extraLarge || item.coverImage?.large || item.coverImage?.medium || null,
    bannerImage: item.bannerImage || null,
    description: item.description || '',
    episodes: item.episodes ?? null,
    status: item.status || null,
    score: item.averageScore ? item.averageScore / 10 : null,
    genres: item.genres || [],
    format: item.format || null,
    year: item.seasonYear || item.startDate?.year || null
  };
}

router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2 || q.length > 120) return res.status(400).json({ success: false, error: 'Search query must be 2–120 characters.' });
  try {
    const data = await queryAniList(QUERIES.search, { search: q });
    return res.json({ success: true, results: (data.Page?.media || []).map(normalize) });
  } catch { return res.status(502).json({ success: false, error: 'Anime search is temporarily unavailable.' }); }
});

router.get('/trending', async (_req, res) => {
  try {
    const data = await queryAniList(QUERIES.trending);
    return res.json({ success: true, results: (data.Page?.media || []).map(normalize) });
  } catch { return res.status(502).json({ success: false, error: 'Trending anime is temporarily unavailable.' }); }
});

router.get('/info', async (req, res) => {
  const id = Number(req.query.id);
  const q = String(req.query.q || '').trim();
  if ((!Number.isInteger(id) || id < 1) && q.length < 2) return res.status(400).json({ success: false, error: 'Provide a valid AniList id or a search query of at least two characters.' });
  try {
    const data = await queryAniList(QUERIES.info, { id: Number.isInteger(id) && id > 0 ? id : null, search: q || null });
    if (!data.Media) return res.status(404).json({ success: false, error: 'Anime title not found.' });
    return res.json({ success: true, anime: normalize(data.Media) });
  } catch { return res.status(502).json({ success: false, error: 'Anime details are temporarily unavailable.' }); }
});

module.exports = router;
