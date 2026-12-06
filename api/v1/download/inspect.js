const ALLOWED_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"]);

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  const rawUrl = req.query.url;
  if (!rawUrl) {
    return res.status(400).json({ success: false, error: "Missing required query parameter: url" });
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return res.status(400).json({ success: false, error: "Invalid URL" });
  }

  if (!["http:", "https:"].includes(parsed.protocol) || !ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
    return res.status(400).json({ success: false, error: "Unsupported URL. YouTube links only for this first module." });
  }

  let videoId = "";
  if (parsed.hostname.toLowerCase() === "youtu.be") {
    videoId = parsed.pathname.split("/").filter(Boolean)[0] || "";
  } else {
    videoId = parsed.searchParams.get("v") || parsed.pathname.match(/\/(?:shorts|embed|live)\/([^/?]+)/)?.[1] || "";
  }

  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ success: false, error: "Could not identify a valid YouTube video ID" });
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  try {
    const response = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`);
    if (!response.ok) {
      return res.status(422).json({ success: false, error: "YouTube metadata is unavailable for this video" });
    }
    const meta = await response.json();
    return res.status(200).json({
      success: true,
      stage: "inspection",
      platform: "youtube",
      videoId,
      title: meta.title,
      uploader: meta.author_name,
      uploaderUrl: meta.author_url,
      thumbnail: meta.thumbnail_url,
      canonicalUrl,
      mediaDownload: {
        available: false,
        message: "Media extraction is not implemented yet."
      }
    });
  } catch {
    return res.status(502).json({ success: false, error: "Could not reach YouTube metadata service" });
  }
};
