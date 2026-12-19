# DFS SourceAPI

Node.js Express API backend for RedDragon and DFS web tools.

## Panel deployment

1. Upload/pull this repository into your Node.js panel app.
2. Use Node.js 20+ (Node 22 recommended), run `npm install`, and start with `npm start`.
3. Configure `PORT` to the panel's assigned port. Do not hard-code the panel port.
4. Add `TMDB_API_READ_ACCESS_TOKEN` in the panel environment to enable Movie Box movie search/trending/details.
5. Install yt-dlp on the same container/host that runs Node. The YouTube module invokes either the `yt-dlp` executable or Python's yt-dlp module:
   ```sh
   python3 -m pip install --upgrade yt-dlp
   ```
   FFmpeg is recommended and required for merging separate video/audio streams and MP3 conversion. If the panel does not allow Python/FFmpeg binaries, host the backend in a container or VPS where they can be installed.
6. Set the bot's `DFS_API_BASE_URL` to the public backend origin. This API does not implement a custom API-key middleware by default.
7. Use `GET /api`, `GET /api/v1/modules`, and the module routes to verify the backend. A working HTTP response alone does not prove media downloads succeed; test a short public video and a small APK from the bot.

## Routes

- `GET /api` - health status
- `GET /api/v1/modules` - module catalog
- `GET /api/v1/movies?action=trending` - trending movies (TMDB token required)
- `GET /api/v1/movies?q=movie title` - movie search (TMDB token required)
- `GET /api/v1/youtube?url=https://youtu.be/VIDEO_ID&action=info` - metadata and available video heights
- `GET /api/v1/youtube?url=https://youtu.be/VIDEO_ID&action=download&type=video&quality=720` - video binary
- `GET /api/v1/youtube?url=https://youtu.be/VIDEO_ID&action=download&type=audio` - MP3 binary
- `GET /api/v1/apk/search?q=whatsapp` - Aptoide search
- `GET /api/v1/apk/details?package=com.whatsapp` - app details
- `GET /api/v1/apk/download?package=com.whatsapp` - APK binary proxy

## Limits and notes

Bot media delivery currently limits YouTube downloads to 100 MB. APK endpoint permits files up to 200 MB. yt-dlp is limited to 100 MB per output file and 15 minutes per download. Provider availability, geoblocking, video age restrictions, and Aptoide availability can affect individual requests. Only download and share content you are authorized to use.
