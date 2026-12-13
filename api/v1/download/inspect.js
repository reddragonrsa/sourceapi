'use strict';

const HOSTS = {
  youtube: new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']),
  tiktok: new Set(['tiktok.com', 'www.tiktok.com', 'm.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com']),
  instagram: new Set(['instagram.com', 'www.instagram.com']),
  facebook: new Set(['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.watch']),
  x: new Set(['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com']),
  pinterest: new Set(['pinterest.com', 'www.pinterest.com', 'pin.it']),
  reddit: new Set(['reddit.com', 'www.reddit.com', 'old.reddit.com', 'redd.it', 'www.redd.it', 'v.redd.it'])
};

const POLICY_MESSAGES = {
  youtube: 'YouTube Data API provides metadata, not arbitrary media downloads.',
  tiktok: 'TikTok documents account-consented Data Portability exports for eligible users; it does not provide an arbitrary public-URL downloader.',
  instagram: 'Instagram APIs provide permissioned, account-scoped media access; this service has no connected account authorization.',
  facebook: 'Facebook Graph API media access is permissioned and object-scoped; this service has no connected account authorization.',
  x: 'The X API provides media metadata; no general arbitrary media download endpoint is configured.',
  pinterest: 'Pinterest API provides authorized Pin metadata; no generic media download endpoint is configured.',
  reddit: 'Reddit OAuth API provides documented content access; no general media-file downloader is configured.'
};

function getPlatform(hostname) {
  for (const [platform, hosts] of Object.entries(HOSTS)) if (hosts.has(hostname)) return platform;
  return null;
}

function getYouTubeId(url) {
  const host = url.hostname.toLowerCase();
  if (host === 'youtu.be') return url.pathname.split('/').filter(Boolean)[0] || '';
  return url.searchParams.get('v') || url.pathname.match(/\/(?:shorts|embed|live)\/([^/?]+)/)?.[1] || '';
}

module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed' });
  const rawUrl = req.query.url;
  if (!rawUrl || Array.isArray(rawUrl)) return res.status(400).json({ success: false, error: 'Missing or invalid query parameter: url' });

  let parsed;
  try { parsed = new URL(rawUrl); } catch { return res.status(400).json({ success: false, error: 'Invalid URL' }); }
  const platform = ['http:', 'https:'].includes(parsed.protocol) ? getPlatform(parsed.hostname.toLowerCase()) : null;
  if (!platform) return res.status(400).json({ success: false, error: 'Unsupported URL. Supported platforms: YouTube, TikTok, Instagram, Facebook, X, Pinterest, and Reddit.' });
  parsed.protocol = 'https:';

  if (platform !== 'youtube') {
    return res.json({
      success: true,
      stage: 'inspection',
      platform,
      canonicalUrl: parsed.href,
      metadata: { available: false, message: 'Provider-authorized metadata access is not configured for this URL.' },
      mediaDownload: { available: false, message: POLICY_MESSAGES[platform] }
    });
  }

  const videoId = getYouTubeId(parsed);
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return res.status(400).json({ success: false, error: 'Could not identify a valid YouTube video ID' });
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const fallbackThumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  let meta = null;
  let metadataError = null;
  try {
    const response = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`, { headers: { 'User-Agent': 'DFS-API/1.0' }, signal: AbortSignal.timeout(10_000) });
    if (response.ok) meta = await response.json();
    else metadataError = `YouTube metadata service returned HTTP ${response.status}`;
  } catch { metadataError = 'Could not reach YouTube metadata service'; }

  return res.json({
    success: true,
    stage: 'inspection',
    platform,
    videoId,
    title: meta?.title || null,
    uploader: meta?.author_name || null,
    uploaderUrl: meta?.author_url || null,
    thumbnail: meta?.thumbnail_url || fallbackThumbnail,
    canonicalUrl,
    metadata: { available: Boolean(meta), message: meta ? 'YouTube metadata retrieved successfully.' : metadataError },
    mediaDownload: { available: false, message: POLICY_MESSAGES.youtube }
  });
};
