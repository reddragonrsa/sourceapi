# APK search provider notes

The DFS APK search module calls Aptoide API v7 from the backend. The reference URL is <https://ws75.aptoide.com/api/7/apps/search?info=1>.

The search endpoint is `https://ws75.aptoide.com/api/7/apps/search`. It requires the `query` parameter; `limit`, `lang`, and `trusted` are supported. The documented response includes `datalist.list[]`, with app name/package/developer fields and file metadata under `file`, including `vername`, `filesize`, `path`, and `malware.rank`. The DFS API normalizes these fields and returns only HTTPS download links. The bot receives the normalized response from its own DFS API endpoint.
