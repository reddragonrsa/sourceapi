const ALLOWED_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"]);

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  const rawUrl = req.query.url;
  if (!rawUrl || Array.isArray(rawUrl)) {
    return res.status(400).json({ success: false, error: "Missing or invalid query parameter: url" });
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return res.status(400).json({ success: false, error: "Invalid URL" });
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!["http:", "https:"].includes(parsed.protocol) || !ALLOWED_HOSTS.has(hostname)) {
    return res.status(400).json({
      success: false,
      error: "Unsupported URL. YouTube links only for this first module."
    });
  }

  let videoId = "";
  if (hostname === "youtu.be") {
    videoId = parsed.pathname.split("/").filter(Boolean)[0] || "";
  } else {
    videoId =
      parsed.searchParams.get("v") ||
      parsed.pathname.match(/\/(?:shorts|embed|live)\/([^/?]+)/)?.[1] ||
      "";
  }

  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ success: false, error: "Could not identify a valid YouTube video ID" });
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const fallbackThumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  let meta = null;
  let metadataError = null;

  try {
    const response = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
      { headers: { "User-Agent": "DFS-API/1.0" } }
    );

    if (response.ok) {
      meta = await response.json();
    } else {
      metadataError = `YouTube metadata service returned HTTP ${response.status}`;
    }
  } catch {
    metadataError = "Could not reach YouTube metadata service";
  }

  return res.status(200).json({
    success: true,
    stage: "inspection",
    platform: "youtube",
    videoId,
    title: meta?.title || null,
    uploader: meta?.author_name || null,
    uploaderUrl: meta?.author_url || null,
    thumbnail: meta?.thumbnail_url || fallbackThumbnail,
    canonicalUrl,
    metadata: {
      available: Boolean(meta),
      message: meta ? "YouTube metadata retrieved successfully." : metadataError
    },
    mediaDownload: {
      available: false,
      message: "Media extraction is not implemented yet. The Node.js downloader will handle this."
    }
  });
};
