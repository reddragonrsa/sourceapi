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
| `POST /api/v1/images/generate` | JSON `{ "prompt": "..." }`; returns a base64 data URL. Requires backend-only `HF_TOKEN` and the exact provider endpoint in `HF_IMAGE_ENDPOINT_URL`. The endpoint is deliberately not guessed. |
| `GET /api/v1/tools/styletext?text=...&style=...` | Unicode styles: `bold`, `italic`, `monospace`, `uppercase`, `lowercase`, `title`, `reverse`; includes character/word counts. |
| `GET /api/v1/tools/qr?text=...` | PNG QR code response (not JSON). |
| `GET /api/v1/movies?q=...&type=movie|tv|all` | TMDB title search; `type` defaults to `movie`. |
| `GET /api/v1/movies?action=trending&type=movie|tv|all&page=1` | Weekly TMDB trending list. |
| `GET /api/v1/movies?action=popular&type=movie|tv|all&page=1` | TMDB movie/TV popular lists. `action=most-watched` is an alias, but the ordering is based on TMDB popularity score, **not verified view counts**. |
| `GET /api/v1/movies?id=...&type=movie|tv` | TMDB title details and an available YouTube trailer key. |
| `GET /api/v1/youtube?url=...` and `GET /api/v1/download/inspect?url=...` | Current checked-in capability is URL validation and public YouTube metadata inspection only. It does **not** extract or download media. The full YouTube router/provider source is not present in this backend checkout. |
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

`HUGGINGFACEHUB_API_TOKEN` is accepted as a legacy alias for `HF_TOKEN`. AI chat and TMDB requests return a structured `503` when their required credentials are absent. Image search and text utilities do not require provider credentials. Anime and Commons routes require outbound connectivity to their respective public APIs.

## Pterodactyl deployment

1. Create/choose a Node.js server with a Node 20+ runtime and bind/allocate **port 6988**. The panel's published allocation must forward to container port 6988.
2. Upload or clone the backend repository on the server. Configure the startup command as `npm start`; install production dependencies with `npm ci --omit=dev`.
3. Add backend environment variables from the table above in the panel. Set `CORS_ORIGIN` to `https://sourceapi-lemon.vercel.app` and the exact Vercel Preview origin(s) you intend to test. Keep HF and TMDB tokens private.
4. Start the process and verify `https://api.reddragonrsa.com/api/health` and `/api/v1/modules`. Confirm DNS/TLS for the domain reaches port 6988 through the host's proxy before testing from Vercel.
5. After backend reachability and CORS work, set `VITE_DFS_API_BASE_URL=https://api.reddragonrsa.com` on the Vercel project's **Production, Preview, and Development** environments, deploy a Preview branch, test it, then promote/merge for Production.

## Local verification

`npm test` performs JavaScript syntax checks and local HTTP contract tests. The tests intentionally run without provider credentials and verify honest `503`/`not_installed` states as well as local utilities, CORS, health, and route validation. Live-provider success depends on outbound network and the relevant backend credentials.
