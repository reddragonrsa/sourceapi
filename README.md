# DFS API

Node.js and Express API for the RedDragon RSA backend. The Pterodactyl listener keeps its existing `PORT` setting and falls back to `6988`. The service adds AI, image, anime and text-tool routes while retaining the TMDB Movies API. Hugging Face secrets stay on the backend.

## API endpoints

| Module | Endpoint | Method and purpose |
| --- | --- | --- |
| Status | `/api/v1/modules` | `GET`; cached provider/configuration readiness for each module. A configured token is not reported as a passed inference test. |
| API Explorer | `/api/v1/docs`, `/api/v1/docs/openapi.json`, `/api/v1/docs/endpoints`, `/api/v1/docs/endpoints/:module` | `GET`; JSON registry generated from the runtime Express routes, with illustrative request/response examples and secret-free configuration flags. |
| API Explorer tools | `/api/v1/docs/build-url`, `/api/v1/docs/validate-request` | `POST`; validate registered paths, query/body fields and build URLs using `PUBLIC_API_BASE_URL`. These routes do not execute requests or fetch caller URLs. |
| AI chat | `/api/v1/ai/chat` | `POST`; assistant chat with optional recent `history`. |
| AI tasks | `/api/v1/ai/tasks` | `POST`; `summarize`, `translate`, `rewrite`, `classify`, grounded `qa`, or `grammar`. |
| Image understanding | `/api/v1/ai/vision` | `POST multipart/form-data`; attach one JPEG, PNG or WebP as `image` and optionally a `prompt`. Max 4 MB. |
| Embeddings | `/api/v1/ai/embeddings` | `POST`; 1–32 strings, with `inputType` `query` or `passage`. |
| Text-to-image | `/api/v1/ai/image` or `/api/v1/images/generate` | `POST`; JSON `{ "prompt": "..." }`; returns image bytes. |
| Image search | `/api/v1/images/search?q=...&limit=10` | `GET`; Google Custom Search image results by default. Use `source=commons` for the Wikimedia Commons compatibility source. Google results expose an opaque short-lived relay ID and do not assert image licensing. Legacy alias `/api/v1/image` is also mounted. |
| Image metadata and relay | `/api/v1/images/:pageId`, `/api/v1/images/file/:pageId` | `GET`; serves Commons page IDs and Google opaque IDs. Google results expire after 10 minutes and remote images are fetched through a DNS/redirect-validated relay capped at 12 MB. |
| Anime search | `/api/v1/anime/search?q=...` | `GET`; AniList GraphQL search. Supports `page` and `limit`. |
| Anime popular / trending | `/api/v1/anime/popular`, `/api/v1/anime/trending` | `GET`; AniList popularity and trending rankings (not current-season-only results). |
| Anime details | `/api/v1/anime/:id`, `/api/v1/anime/:id/characters`, `/api/v1/anime/:id/episodes` | `GET`; AniList details and characters. The episodes route returns AniList-listed streaming episode links where available, not a complete episode catalog or hosted media. |
| Auto-reply | `/api/v1/auto-reply/reply` | `POST`; separate, stateless AI response module for opted-in WhatsApp private chats. |
| YouTube search and resolution | `/api/v1/youtube/search?q=...`, `/api/v1/youtube/download?url=...&format=audio\|video` | `GET`; server-side search and provider resolution return normalized metadata and a short-lived DFS media path. |
| YouTube media relay | `/api/v1/youtube/media/:token` | `GET`; authenticated, expiring media route relays bounded audio/video bytes through DFS. The bot does not fetch provider CDN URLs. |
| YouTube inspection | `/api/v1/youtube/inspect?url=...` | `GET`; retained URL validation and oEmbed metadata lookup. |
| Downloaders | `/api/v1/downloaders/:platform/resolve?url=...`, `/api/v1/downloaders/direct/resolve?url=...`, `/api/v1/downloaders/media/:token` | `GET`; authenticated resolution and short-lived bounded relay for TikTok, Instagram, Facebook, X, Pinterest, Reddit and public HTTPS media. `:platform=youtube` delegates to the existing YouTube resolver and relay. |
| APK search | `/api/v1/apk/search?q=...&limit=5` | `GET`; Aptoide app search normalized by the DFS backend. |
| Text tools | `/api/v1/tools/summarize`, `/translate`, `/rewrite`, `/grammar`, `/classify` | `POST`; JSON `{ "text": "..." }`; translation needs `targetLanguage`, rewriting may include `style`, and classification needs a finite `labels` list. These use Hugging Face. |
| Text utilities | `/api/v1/tools/extract`, `/api/v1/tools/stats` | `POST`; extract `urls`, `emails`, `hashtags` or `mentions`; calculate character, word, line and sentence counts. |
| Movie Box | `/api/v1/movies` | `GET`; backward-compatible movie search/details plus TV search/details, popular and trending. See examples below. |
| Public status page | `/premium` | RedDragon-branded page populated from the same module status registry. |

All AI and text-tool requests use `{ "success": true, ... }` on success and structured `{ "success": false, "error": { "code", "message" } }` responses on failure. AI/text-tool routes accept `Authorization: Bearer <AI_API_KEY or DFS_BOT_API_KEY>`; image, downloader and other protected bot-facing routes require the configured `DFS_BOT_API_KEY`. Protected routes return 503 when their required auth secret is not configured. The Hugging Face and Google CSE credentials are never accepted from a client request. Registry examples are explicitly illustrative, not test results. For actual endpoint tests, the frontend calls the registered URL directly and measures the returned HTTP status, duration and body; the docs service never acts as a request proxy.

## API Explorer workflow

Fetch `GET /api/v1/docs/endpoints` for the registered route catalogue or `GET /api/v1/docs/openapi.json` for OpenAPI 3.1. The registry identifies each method, path template, path/query/body fields, auth requirement, examples and current configuration status. Configuration flags only indicate whether required settings are present; they do not claim a provider call succeeded. Response examples are labelled illustrative.

Build a complete URL with `POST /api/v1/docs/build-url`, for example `{"endpoint":"/api/v1/youtube/search","method":"GET","query":{"q":"Adele"}}`. Validate requests with `POST /api/v1/docs/validate-request` using the same `endpoint`, `method`, `pathParams`, `query`, `body` and (for multipart routes) `files` fields. These two endpoints are rate-limited to 20 requests per minute outside test mode. Set `PUBLIC_API_BASE_URL` in the backend environment for full public URLs; if it is unset, URL generation returns a configuration error rather than guessing a host.

The docs API does not proxy or execute endpoint requests. To show real HTTP status, elapsed time and response JSON in a frontend API Explorer, call the generated registered URL directly from the frontend, add the caller's bearer credential there, and measure the actual response. Configure `CORS_ORIGIN` to the allowed frontend origin(s); never place a backend/provider secret in browser code.

## Example requests

Set `API_BASE` to the Pterodactyl backend URL. Send the application API key only from a trusted backend such as RED XMD or a Vercel server-side route. Do not insert it into browser JavaScript or `NEXT_PUBLIC_*` variables.

```sh
curl "$API_BASE/api/v1/ai/chat" \
  -H "Authorization: Bearer $AI_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"message":"Explain what RedDragon RSA offers in one sentence."}'

curl "$API_BASE/api/v1/ai/tasks" \
  -H "Authorization: Bearer $AI_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"task":"qa","input":"What is the server port?","context":"The RedDragon backend uses port 6988."}'

curl "$API_BASE/api/v1/tools/translate" \
  -H "Authorization: Bearer $AI_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"text":"Welcome to RedDragon RSA.","targetLanguage":"isiZulu"}'

curl "$API_BASE/api/v1/images/search?q=African%20wildlife&limit=5" \
  -H "Authorization: Bearer $DFS_BOT_API_KEY"
curl "$API_BASE/api/v1/images/search?q=African%20wildlife&source=commons&limit=5" \
  -H "Authorization: Bearer $DFS_BOT_API_KEY"
curl "$API_BASE/api/v1/anime/search?q=One%20Piece&limit=5"
curl "$API_BASE/api/v1/anime/popular?limit=5"
curl "$API_BASE/api/v1/anime/123/characters?limit=10"
curl "$API_BASE/api/v1/anime/123/episodes"
curl "$API_BASE/api/v1/movies?action=popular&type=tv&page=1"
curl "$API_BASE/api/v1/movies?action=trending&type=movie&period=week"
curl "$API_BASE/api/v1/downloaders/tiktok/resolve?url=https%3A%2F%2Fwww.tiktok.com%2F%40creator%2Fvideo%2F123456789" \
  -H "Authorization: Bearer $DFS_BOT_API_KEY"
```

For vision, send `multipart/form-data` to `/api/v1/ai/vision` with fields `image` and optional `prompt`. For generated images, send an authenticated JSON request to `/api/v1/images/generate`; save the raw response body as an image. Google image search needs an existing Custom Search JSON API account. Google results have unknown licensing unless the source page says otherwise; verify rights before display or reuse. Commons search includes a source page, creator and license when supplied. Preserve Commons attribution when displaying or republishing that material.

## Backend environment

Copy `.env.example` to a private `.env` for Termux testing. In Pterodactyl, set these in the server's private environment panel. Make a fine-grained Hugging Face token with Inference Providers permission. Generate a long random `AI_API_KEY` and `DFS_BOT_API_KEY`, for example with `openssl rand -hex 32`, and share them only with trusted server-side callers. AI and text-tool routes accept either key; protected image, anime, movie, YouTube, APK and downloader routes require `DFS_BOT_API_KEY` and return 503 if it is missing. Google Images requires `GOOGLE_CSE_API_KEY` and `GOOGLE_CSE_ID` from an eligible existing Google Custom Search JSON API account. Set `PUBLIC_API_BASE_URL` to the deployed API origin to enable complete URLs in the docs builder. Set `PORT=6988` only if Pterodactyl does not inject its assigned value.

The default model/provider mappings were checked against the Hugging Face Hub on 13 December 2026 without running inference: `Qwen/Qwen3-30B-A3B-Instruct-2507` had Nebius live; `google/gemma-3-4b-it` had DeepInfra and Parasail live; `black-forest-labs/FLUX.1-schnell` had fal-ai and Wavespeed live, while DeepInfra reported an error; `intfloat/multilingual-e5-large-instruct` had DeepInfra and hf-inference live. Gemma and FLUX are gated on Hugging Face and may require accepting model terms. Provider mappings, model access and prices can change. Check current Hub mappings before deployment and verify any paid inference with a small authenticated call.

Hugging Face Inference Providers are metered. The integration plan in the previous delivery includes pricing and model-selection context; the actual charge depends on provider and usage. Free accounts do not imply free inference. Image generation costs separately. Set usage limits/alerts at the provider and monitor request counts. Rate limits here use in-memory storage; use a shared Redis store and per-caller quotas for multiple Node processes or replicas. Timeouts and output caps are enforced, but user-facing quotas and spending budgets still need operational monitoring.

## Provider notes and status meanings

Anime uses the public AniList GraphQL API; its episode route only exposes streaming links listed by AniList and may return no results. Google image search uses Google's Custom Search JSON API and requires backend caller authentication. Google closed that API to new customers and schedules its discontinuation for 1 January 2027. An eligible existing customer needs an API key and Programmable Search Engine ID. With valid caller authentication but no eligible Google credentials, default image search returns `GOOGLE_IMAGE_NOT_CONFIGURED`; Commons remains explicitly available as `source=commons`. See [Google's API overview](https://developers.google.com/custom-search/v1/overview). The Movie Box uses the existing TMDB bearer-token integration. TMDB `popular` and `trending` results are provider popularity/ranking signals, not verified audience view counts; the API does not label them “most watched.”

`/api/v1/modules` and `/premium/api/dashboard` check AniList GraphQL, YouTube search response markers, Aptoide search, Wikimedia Commons compatibility, and TMDB movie search when a token exists. Results are cached for five minutes. Google CSE is not probed because its requests consume quota and may incur cost. Hugging Face inference is not probed. `active` means a live provider endpoint probe returned a valid response; fixture tests do not produce `active`. `configured_unverified` means credentials or routes exist but the relevant endpoint has not passed a live test. `partial` means some local tools exist while AI features need configuration. `requires_config`, `provider_error` and `unavailable` are reported directly.

The live smoke run on 13 December 2026 returned successful search responses from YouTube, AniList and Aptoide. Their module states were `active` after those endpoint checks. Google returned `requires_config`; `GOOGLE_CSE_API_KEY` and `GOOGLE_CSE_ID` were absent. Downloader tests passed with fixtures, but live downloader resolution was not attempted; its state remains `requires_config` until `DFS_BOT_API_KEY` is configured. AI and auto-reply inference were not run because `HF_TOKEN` and API credentials were absent. Movie routes were fixture-tested; live TMDB access was blocked by the absent `TMDB_API_READ_ACCESS_TOKEN`. The test suite uses mocked providers for deterministic success/error coverage and is not evidence of provider availability. See [`docs/COMPLETION-REPORT.md`](docs/COMPLETION-REPORT.md) for detailed results and remaining blockers.

Provider references: [AniList API documentation](https://anilist.gitbook.io/anilist-apiv2-docs/), [AniList GraphQL endpoint](https://graphql.anilist.co/), [Google Custom Search JSON API overview](https://developers.google.com/custom-search/v1/overview), [Wikimedia Commons API search](https://www.mediawiki.org/wiki/API:Search), [Wikimedia Commons image info](https://www.mediawiki.org/wiki/API:Imageinfo), and [TMDB API getting started](https://developer.themoviedb.org/docs/getting-started). Model/provider metadata was checked against the [Hugging Face Hub model API](https://huggingface.co/docs/hub/api) on 13 December 2026; the repository records model IDs and observed provider mappings above but does not treat metadata as a guarantee of availability or price.

The downloader routes live in the backend. The current bot integration routes its social downloaders and `.download` command through DFS and preserves the existing command aliases/menu category; provider outcomes still require live verification. This repository has no Vercel frontend project; `/premium` is served by this backend. A separate Vercel frontend should call a same-origin/server-side proxy that stores API credentials only in server-side environment variables. Browser code must never receive any backend secret.

## Deployment modes

For a conventional Node.js host, run `npm ci` and `npm start`. `server.js` listens on the platform-provided `PORT`, falling back to `6988`, and binds to `0.0.0.0`. The listening server starts only when `server.js` is executed directly; importing it does not open a port. The same Express application is exported by both `server.js` and `api/index.js`, so health, docs and API routes cannot drift into separate status-only handlers.

For a Vercel deployment of this backend repository, Vercel's Express integration can detect the root `server.js` application and route requests through the Express app as a Function. In that deployment mode the public address is the Vercel HTTPS domain, not a fixed public IP and port `6988`; Vercel controls the function runtime port. If the requirement is specifically a Node server listening on port `6988`, deploy this backend to the existing Node/Pterodactyl host instead and let the Vercel frontend call that backend origin.

For a separate Vercel frontend plus Node backend, set the frontend's non-secret API base URL to the backend's HTTPS origin and set backend `PUBLIC_API_BASE_URL` to that same origin. Configure `CORS_ORIGIN` with the exact Vercel frontend origin(s), comma-separated if needed. If the frontend uses a server-side proxy, store `DFS_BOT_API_KEY` and other provider secrets only in that Vercel project's server-side environment; do not put them in client-visible `NEXT_PUBLIC_*` settings. No frontend repository or deployed frontend URL is included here, so its specific environment-variable name and route contract must be confirmed against that source.

## Install, test and run

Use Node.js 18.18 or later. On the Pterodactyl server or Termux:

```sh
npm ci
cp .env.example .env   # local testing only; edit privately
npm test
npm start
```

The server keeps the existing `PORT` selection and defaults to `6988`. For the WhatsApp bot connection, set `DFS_API_BASE_URL` and `DFS_API_KEY` on the bot host, and set the matching `DFS_BOT_API_KEY` on this API server. Keep `HF_TOKEN`, `AI_API_KEY`, and `TMDB_API_READ_ACCESS_TOKEN` only on the backend. The bot remains on port `1312`; no port change is required. Deploy the frontend separately on Vercel and do not expose backend credentials to browser code.
