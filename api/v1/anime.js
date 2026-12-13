'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');

const router = express.Router();
const ANILIST = 'https://graphql.anilist.co';
router.use(rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false }));

async function queryAniList(query, variables = {}) {
  const response = await fetch(ANILIST, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok) {
    const error = new Error('Anime provider request failed.');
    error.status = response.status === 429 ? 429 : 502;
    throw error;
  }
  const result = await response.json();
  if (result.errors?.length || !result.data) {
    const error = new Error('Anime provider returned an invalid response.');
    error.status = 502;
    throw error;
  }
  return result.data;
}

function pageValue(value) {
  const page = Number.parseInt(value, 10);
  return Number.isInteger(page) && page >= 1 && page <= 10 ? page : 1;
}

function pageSize(value) {
  const size = Number.parseInt(value, 10);
  return Number.isInteger(size) && size >= 1 && size <= 25 ? size : 10;
}

function numericId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647 ? id : null;
}

function sendProviderError(res, error) {
  const status = error.status || 502;
  return res.status(status).json({ success: false, error: { code: status === 429 ? 'ANIME_RATE_LIMITED' : 'ANIME_PROVIDER_ERROR', message: status === 429 ? 'Anime provider rate limit reached. Retry later.' : 'Anime data provider is temporarily unavailable.' } });
}

const LIST_FIELDS = `id idMal title { romaji english native } description(asHtml: false) format status episodes duration season seasonYear averageScore popularity trending genres coverImage { large extraLarge } bannerImage siteUrl`;

router.get('/search', async (req, res) => {
  const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (search.length < 2 || search.length > 100) return res.status(400).json({ success: false, error: { code: 'INVALID_QUERY', message: 'q must contain 2 to 100 characters.' } });
  const page = pageValue(req.query.page);
  const perPage = pageSize(req.query.limit);
  const query = `query($search:String,$page:Int,$perPage:Int){Page(page:$page,perPage:$perPage){pageInfo{hasNextPage total} media(search:$search,type:ANIME,sort:SEARCH_MATCH,isAdult:false){${LIST_FIELDS}}}}`;
  try {
    const data = await queryAniList(query, { search, page, perPage });
    const result = data.Page;
    return res.json({ success: true, provider: 'AniList', page, perPage, hasNextPage: result.pageInfo.hasNextPage, total: result.pageInfo.total, results: result.media });
  } catch (error) { return sendProviderError(res, error); }
});

router.get('/popular', async (req, res) => {
  const page = pageValue(req.query.page);
  const perPage = pageSize(req.query.limit);
  const query = `query($page:Int,$perPage:Int){Page(page:$page,perPage:$perPage){pageInfo{hasNextPage total} media(type:ANIME,sort:POPULARITY_DESC,isAdult:false){${LIST_FIELDS}}}}`;
  try {
    const data = await queryAniList(query, { page, perPage });
    return res.json({ success: true, provider: 'AniList', ranking: 'popularity', page, perPage, hasNextPage: data.Page.pageInfo.hasNextPage, total: data.Page.pageInfo.total, results: data.Page.media });
  } catch (error) { return sendProviderError(res, error); }
});

router.get('/trending', async (req, res) => {
  const page = pageValue(req.query.page);
  const perPage = pageSize(req.query.limit);
  const query = `query($page:Int,$perPage:Int){Page(page:$page,perPage:$perPage){pageInfo{hasNextPage total} media(type:ANIME,sort:TRENDING_DESC,isAdult:false){${LIST_FIELDS}}}}`;
  try {
    const data = await queryAniList(query, { page, perPage });
    return res.json({ success: true, provider: 'AniList', ranking: 'trending', page, perPage, hasNextPage: data.Page.pageInfo.hasNextPage, total: data.Page.pageInfo.total, results: data.Page.media });
  } catch (error) { return sendProviderError(res, error); }
});

router.get('/:id/characters', async (req, res) => {
  const id = numericId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Anime ID must be a positive AniList ID.' } });
  const page = pageValue(req.query.page);
  const perPage = pageSize(req.query.limit);
  const query = 'query($id:Int,$page:Int,$perPage:Int){Media(id:$id,type:ANIME){characters(page:$page,perPage:$perPage,sort:ROLE){pageInfo{hasNextPage total} edges{role node{id name{full native} image{large} siteUrl}}}}}';
  try {
    const data = await queryAniList(query, { id, page, perPage });
    if (!data.Media) return res.status(404).json({ success: false, error: { code: 'ANIME_NOT_FOUND', message: 'Anime title was not found.' } });
    const characters = data.Media.characters;
    return res.json({ success: true, provider: 'AniList', animeId: id, page, hasNextPage: characters.pageInfo.hasNextPage, total: characters.pageInfo.total, results: characters.edges.map((edge) => ({ role: edge.role, character: edge.node })) });
  } catch (error) { return sendProviderError(res, error); }
});

router.get('/:id/episodes', async (req, res) => {
  const id = numericId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Anime ID must be a positive AniList ID.' } });
  const query = 'query($id:Int){Media(id:$id,type:ANIME){id streamingEpisodes{title thumbnail url site}}}';
  try {
    const data = await queryAniList(query, { id });
    if (!data.Media) return res.status(404).json({ success: false, error: { code: 'ANIME_NOT_FOUND', message: 'Anime title was not found.' } });
    const episodes = (data.Media.streamingEpisodes || []).filter((episode) => {
      try { return new URL(episode.url).protocol === 'https:'; } catch { return false; }
    });
    return res.json({ success: true, provider: 'AniList', animeId: id, catalogType: 'available streaming episode links', results: episodes });
  } catch (error) { return sendProviderError(res, error); }
});

router.get('/:id', async (req, res) => {
  const id = numericId(req.params.id);
  if (!id) return res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Anime ID must be a positive AniList ID.' } });
  const query = `query($id:Int){Media(id:$id,type:ANIME){${LIST_FIELDS} studios(isMain:true){nodes{name}}}}`;
  try {
    const data = await queryAniList(query, { id });
    if (!data.Media) return res.status(404).json({ success: false, error: { code: 'ANIME_NOT_FOUND', message: 'Anime title was not found.' } });
    return res.json({ success: true, provider: 'AniList', anime: data.Media });
  } catch (error) { return sendProviderError(res, error); }
});

module.exports = router;
