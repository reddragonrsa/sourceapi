# RedDragon RSA API

Node.js + Express API service for the RedDragon RSA / DFS frontend. The process listens on **port 6988** and is intended for a Pterodactyl Node.js server, not Vercel Functions. Vercel hosts the separate React frontend.

## Run locally

Use Node.js 20 or later. Copy `.env.example` to `.env`, fill in only the provider settings you have, then run:

```sh
npm ci
npm test
npm start
```

The service binds to `0.0.0.0:6988`. `PORT` is shown in the environment sample for panel configuration clarity, but this application intentionally keeps its listener fixed at 6988.

## Endpoints

All routes are prefixed by `https://api.reddragonrsa.com` in production; replace the origin for local or staging use. JSON responses use `{ "success": true, ... }` on success and `{ "success": false, "error": "..." }` on errors unless noted otherwise.

| Method and path | Contract |
| --- | --- |
| `GET /api`, `GET /api/health`, `GET /api/v1/health` | Process health, fixed port, and runtime module registry. An `online` health result means the Express process answered; it does not assert that every upstream provider is reachable. |
| `GET /api/v1/modules` | Module installation/configuration registry. `active` means a route is present and its required local credentials (if any) are configured; external provider reachability is not continuously probed. |
| `POST /api/v1/ai/chat` | JSON `{ "prompt": "..." }` or `{ "messages": [{"role":"user","content":"..."}] }`; returns `{ success, model, message, usage }`. Requires backend-only `HF_TOKEN` and `HF_CHAT_MODEL`. `GET /api/v1/ai/chat?q=...` is also supported. |
| `GET /api/v1/anime/search?q=...` | AniList title search; returns normalized anime results. |
| `GET /api/v1/anime/trending` | Trending AniList titles. |
| `GET /api/v1/anime/info?id=...` or `?q=...` | AniList details by id or title. |
| `GET /api/v1/images/search?q=...` | Wikimedia Commons search; results include image/source URLs and available license/artist metadata. |
| `GET /api/v1/images/random?category=nature` | Random Commons result for a category. |
| `GET /api/v1/bot/images/search?q=...&count=5` | Authenticated Google Custom Search JSON API image search. Requires existing Google API entitlement, `GOOGLE_CSE_API_KEY`, `GOOGLE_CSE_ID`, and `DFS_BOT_API_TOKEN`; Google ends the API on 2027-01-01. |
| `GET /api/v1/bot/weather?place=...`, `/country?q=...`, `/bible?reference=...` | Authenticated server-side proxies for Open-Meteo, REST Countries v5, and Bible lookup. Country lookup also requires `REST_COUNTRIES_API_KEY`; it normalizes the v5 country, capital, currency, language, flag, and code fields. |
| `GET /api/v1/bot/music/search?q=...&provider=...` | Authenticated metadata search across Audius, SoundCloud, Jamendo, Spotify and Apple Music. Returns opaque short-lived `mediaToken` values for available streams; provider credentials stay on the backend. |
| `GET /api/v1/bot/music/stream?token=...` | Authenticated short-lived provider stream proxy, with provider-host checks and a 15 MB limit. Spotify/Apple playback is limited to previews returned by those APIs. |
| `GET /api/v1/bot/youtube/search?q=...` | Authenticated YouTube Data API v3 search. Returns metadata only; it does not download media. Requires `YOUTUBE_DATA_API_KEY`. |
| `GET /api/v1/bot/clip?q=...`, `/waifu`, `/tts?text=...` | Authenticated server-side integrations for the bot's existing clip, anime image, and TTS providers. |
| `POST /api/v1/bot/upload` | Authenticated Catbox upload; raw `application/octet-stream` body, plus `X-File-Name` and `X-File-Mime`; maximum 20 MB. |
| `POST /api/v1/images/generate` | JSON `{ "prompt": "..." }`; returns a base64 data URL. Requires backend-only `HF_TOKEN` and the exact provider endpoint in `HF_IMAGE_ENDPOINT_URL`. The endpoint is deliberately not guessed. |
| `GET /api/v1/tools/styletext?text=...&style=...` | Unicode styles: `bold`, `italic`, `monospace`, `uppercase`, `lowercase`, `title`, `reverse`; includes character/word counts. |
| `GET /api/v1/tools/qr?text=...` | PNG QR code response (not JSON). |
| `GET /api/v1/movies?q=...&type=movie|tv|all` | TMDB title search; `type` defaults to `movie`. |
| `GET /api/v1/movies?action=trending&type=movie|tv|all&page=1` | Weekly TMDB trending list. |
| `GET /api/v1/movies?action=popular&type=movie|tv|all&page=1` | TMDB movie/TV popular lists. `action=most-watched` is an alias, but the ordering is based on TMDB popularity score, **not verified view counts**. |
| `GET /api/v1/movies?id=...&type=movie|tv` | TMDB title details and an available YouTube trailer key. |
| `GET /api/v1/youtube?url=...` and `GET /api/v1/download/inspect?url=...` | Validates YouTube, TikTok, Instagram, Facebook, X, Pinterest and Reddit URLs. YouTube returns public oEmbed metadata; other platforms report metadata authorization as unavailable. Every platform returns `mediaDownload.available=false` because official APIs do not document an arbitrary public-URL downloader. |
| `/api/v1/apk/*` | APKCombo-to-Aptoide migration router is not present in this checkout. Startup preserves the missing module instead of overwriting or fabricating it, and the registry reports `not_installed`. Existing frontend APK UI will receive a not-found response until the migration router is supplied/deployed. |

Requests are rate-limited. CORS accepts the origins in `CORS_ORIGIN`, a comma-separated list; the sample includes the production frontend and Vercel previews. No browser credentials or HF/TMDB tokens are sent to the frontend.

## Environment variables

Set these on the **backend/Pterodactyl server**, not in Vercel, unless explicitly marked public:

| Variable | Purpose |
| --- | --- |
| `PORT=6988` | Documents the panel allocation. The listener remains fixed at port 6988. |
| `CORS_ORIGIN` | Allowed browser origins, comma-separated. Exact origins are preferred; `https://*.vercel.app` is supported for preview branches. |
| `HF_TOKEN` | Private Hugging Face token with Inference Providers permission; enables AI and, with an image endpoint, generation. |
| `HF_CHAT_MODEL` | Hugging Face model ID selected for chat. Must be supplied from the project's intended integration plan. |
| `HF_IMAGE_ENDPOINT_URL` | Exact HTTPS Hugging Face image-generation provider URL from that plan. Never expose it or the token in the frontend. |
| `TMDB_API_READ_ACCESS_TOKEN` | Private TMDB API read token; enables Movie Box search, lists, and details. |
| `DFS_BOT_API_TOKEN` | Random shared secret required by `/api/v1/bot/*`; set the same value as `DFS_API_TOKEN` in the WhatsApp bot panel. |
| `GOOGLE_CSE_API_KEY`, `GOOGLE_CSE_ID` | Existing-project Google Custom Search JSON API credentials for image search. This API closes on 2027-01-01 and is not available to new customers. |
| `YOUTUBE_DATA_API_KEY` | YouTube Data API v3 key for authorized search/metadata only. |
| `REST_COUNTRIES_API_KEY` | REST Countries v5 key used by the bot's country lookup. |
| `SOUNDCLOUD_CLIENT_ID`, `SOUNDCLOUD_CLIENT_SECRET`, `JAMENDO_CLIENT_ID`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `APPLE_MUSIC_DEVELOPER_TOKEN`, `APPLE_MUSIC_STOREFRONT` | Optional server-side credentials for music metadata and permitted streams/previews. |

`HUGGINGFACEHUB_API_TOKEN` is accepted as a legacy alias for `HF_TOKEN`. AI chat and TMDB requests return a structured `503` when their required credentials are absent. Commons image search and text utilities do not require provider credentials. Google image search requires an existing entitled CSE project and is scheduled to end 2027-01-01. `/api/v1/bot/*` routes return `503` until `DFS_BOT_API_TOKEN` is configured. Anime and public bot data routes require outbound connectivity to their providers.

## Pterodactyl deployment

1. Create/choose a Node.js server with a Node 20+ runtime and bind/allocate **port 6988**. The panel's published allocation must forward to container port 6988.
2. Upload or clone the backend repository on the server. Configure the startup command as `npm start`; install production dependencies with `npm ci --omit=dev`.
3. Add backend environment variables from the table above in the panel. Generate `DFS_BOT_API_TOKEN` with `openssl rand -hex 32`, then set the same value as `DFS_API_TOKEN` on the bot. Set `CORS_ORIGIN` to the frontend's production origin and the exact Vercel Preview origin(s) you intend to test. Keep HF, TMDB, CSE, YouTube, REST Countries and music-provider credentials private.
4. Start the process and verify `https://api.reddragonrsa.com/api/health` and `/api/v1/modules`. Confirm DNS/TLS for the domain reaches port 6988 through the host's proxy before testing from Vercel.
5. After backend reachability and CORS work, set `VITE_DFS_API_BASE_URL=https://api.reddragonrsa.com` on the Vercel project's **Production, Preview, and Development** environments, deploy a Preview branch, test it, then promote/merge for Production.

## Local verification

`npm test` performs JavaScript syntax checks and local HTTP contract tests. The tests intentionally run without provider credentials and verify honest `503`/`not_installed` states as well as local utilities, CORS, health, and route validation. Live-provider success depends on outbound network and the relevant backend credentials.
