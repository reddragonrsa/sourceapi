# DFS API

Node.js and Express API for the RedDragon RSA backend. The Pterodactyl listener keeps its existing `PORT` setting and falls back to `6988`. The service adds AI, image, anime and text-tool routes while retaining the TMDB Movies API. Hugging Face secrets stay on the backend.

## API endpoints

| Module | Endpoint | Method and purpose |
| --- | --- | --- |
| Status | `/api/v1/modules` | `GET`; cached provider/configuration readiness for each module. A configured token is not reported as a passed inference test. |
| AI chat | `/api/v1/ai/chat` | `POST`; assistant chat with optional recent `history`. |
| AI tasks | `/api/v1/ai/tasks` | `POST`; `summarize`, `translate`, `rewrite`, `classify`, grounded `qa`, or `grammar`. |
| Image understanding | `/api/v1/ai/vision` | `POST multipart/form-data`; attach one JPEG, PNG or WebP as `image` and optionally a `prompt`. Max 4 MB. |
| Embeddings | `/api/v1/ai/embeddings` | `POST`; 1–32 strings, with `inputType` `query` or `passage`. |
| Text-to-image | `/api/v1/ai/image` or `/api/v1/images/generate` | `POST`; JSON `{ "prompt": "..." }`; returns image bytes. |
| Image search | `/api/v1/images/search?q=...&limit=10` | `GET`; Wikimedia Commons search with attribution and license information. Legacy alias `/api/v1/image` is also mounted. |
| Image metadata | `/api/v1/images/:pageId` | `GET`; validated Wikimedia Commons page ID and attribution details. |
| Anime search | `/api/v1/anime/search?q=...` | `GET`; AniList GraphQL search. Supports `page` and `limit`. |
| Anime popular / trending | `/api/v1/anime/popular`, `/api/v1/anime/trending` | `GET`; AniList popularity and trending rankings (not current-season-only results). |
| Anime details | `/api/v1/anime/:id`, `/api/v1/anime/:id/characters`, `/api/v1/anime/:id/episodes` | `GET`; AniList details and characters. The episodes route returns AniList-listed streaming episode links where available, not a complete episode catalog or hosted media. |
| YouTube inspection | `/api/v1/youtube/inspect?url=...` | `GET`; retained existing URL validation and oEmbed metadata lookup. Media download is not implemented by this inspection route. |
| Text tools | `/api/v1/tools/summarize`, `/translate`, `/rewrite`, `/grammar`, `/classify` | `POST`; JSON `{ "text": "..." }`; translation needs `targetLanguage`, rewriting may include `style`, and classification needs a finite `labels` list. These use Hugging Face. |
| Text utilities | `/api/v1/tools/extract`, `/api/v1/tools/stats` | `POST`; extract `urls`, `emails`, `hashtags` or `mentions`; calculate character, word, line and sentence counts. |
| Movie Box | `/api/v1/movies` | `GET`; backward-compatible movie search/details plus TV search/details, popular and trending. See examples below. |
| Public status page | `/premium` | RedDragon-branded page populated from the same module status registry. |

All JSON AI and text-tool requests use `{ "success": true, ... }` on success and structured `{ "success": false, "error": { "code", "message" } }` responses on failure. AI, generated-image and text-tool endpoints require `Authorization: Bearer $AI_API_KEY`. Public catalog/search routes have rate limits. The Hugging Face token is never accepted from a client request.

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

curl "$API_BASE/api/v1/images/search?q=African%20wildlife&limit=5"
curl "$API_BASE/api/v1/anime/search?q=One%20Piece&limit=5"
curl "$API_BASE/api/v1/anime/popular?limit=5"
curl "$API_BASE/api/v1/anime/123/characters?limit=10"
curl "$API_BASE/api/v1/anime/123/episodes"
curl "$API_BASE/api/v1/movies?action=popular&type=tv&page=1"
curl "$API_BASE/api/v1/movies?action=trending&type=movie&period=week"
```

For vision, send `multipart/form-data` to `/api/v1/ai/vision` with fields `image` and optional `prompt`. For generated images, send an authenticated JSON request to `/api/v1/images/generate`; save the raw response body as an image. Commons search includes a source page, creator and license for each returned image. Preserve that attribution when displaying or republishing Commons material.

## Backend environment

Copy `.env.example` to a private `.env` for Termux testing. In Pterodactyl, set these in the server's private environment panel. Make a fine-grained Hugging Face token with Inference Providers permission. Generate a separate long random `AI_API_KEY`, for example with `openssl rand -hex 32`, and share it only with trusted server-side callers. Set `PORT=6988` only if Pterodactyl does not inject its assigned value.

The default model/provider mappings were checked against the Hugging Face Hub on 13 December 2026 without running inference: `Qwen/Qwen3-30B-A3B-Instruct-2507` had Nebius live; `google/gemma-3-4b-it` had DeepInfra and Parasail live; `black-forest-labs/FLUX.1-schnell` had fal-ai and Wavespeed live, while DeepInfra reported an error; `intfloat/multilingual-e5-large-instruct` had DeepInfra and hf-inference live. Gemma and FLUX are gated on Hugging Face and may require accepting model terms. Provider mappings, model access and prices can change. Check current Hub mappings before deployment and verify any paid inference with a small authenticated call.

Hugging Face Inference Providers are metered. The integration plan in the previous delivery includes pricing and model-selection context; the actual charge depends on provider and usage. Free accounts do not imply free inference. Image generation costs separately. Set usage limits/alerts at the provider and monitor request counts. Rate limits here use in-memory storage; use a shared Redis store and per-caller quotas for multiple Node processes or replicas. Timeouts and output caps are enforced, but user-facing quotas and spending budgets still need operational monitoring.

## Provider notes and status meanings

Anime uses the public AniList GraphQL API; its episode route only exposes streaming links listed by AniList and may return no results. Images are searched through Wikimedia Commons. These are external public services with their own availability and usage rules. The Movie Box uses the existing TMDB bearer-token integration. TMDB `popular` and `trending` results are provider popularity/ranking signals, not verified audience view counts; the API does not label them “most watched.”

`/api/v1/modules` and `/premium/api/dashboard` probe AniList GraphQL, Wikimedia Commons and—when configured—TMDB. The checks are cached for one minute and do not call paid Hugging Face inference. `active` means that the relevant live provider probe passed. `configured_unverified` means required settings exist but no inference/endpoint test has been run. `partial` means some features are available but another feature needs configuration. `requires_config`, `provider_error` and `unavailable` are reported directly. Never use the Hugging Face token as a dashboard status probe.

Provider references: [AniList API documentation](https://anilist.gitbook.io/anilist-apiv2-docs/), [AniList GraphQL endpoint](https://graphql.anilist.co/), [Wikimedia Commons API search](https://www.mediawiki.org/wiki/API:Search), [Wikimedia Commons image info](https://www.mediawiki.org/wiki/API:Imageinfo), and [TMDB API getting started](https://developer.themoviedb.org/docs/getting-started). Model/provider metadata was checked against the [Hugging Face Hub model API](https://huggingface.co/docs/hub/api) on 13 December 2026; the repository records model IDs and observed provider mappings above but does not treat metadata as a guarantee of availability or price.

The current `main` branch does not contain `api/v1/youtube.js` or `api/v1/apk.js`, although `server.js` previously required them. Startup now continues without those missing modules. The existing `api/v1/download/inspect.js` is mounted at `/api/v1/youtube/inspect`; the rest of the YouTube router and the APK/Aptoide route return 503 and are reported as partial or unavailable. No APKCombo code was added or restored, and no Aptoide migration files were present on this branch. Restore or merge the separately maintained YouTube and Aptoide module changes before those modules can be reported as active. This repository also has no Vercel frontend project; the `/premium` dashboard shipped here is served by this backend. A separate Vercel frontend should call a same-origin/server-side proxy that stores `AI_API_KEY` in Vercel's server environment and forwards requests to Pterodactyl. Browser code must never receive either secret.

## Install, test and run

Use Node.js 18.18 or later. On the Pterodactyl server or Termux:

```sh
npm ci
cp .env.example .env   # local testing only; edit privately
npm test
npm start
```

The server keeps the existing `PORT` selection and defaults to `6988`. It does not change or replace the missing YouTube/APK implementation. Deploy the API on the Pterodactyl Node server. Deploy the frontend separately on Vercel; do not deploy a public Hugging Face token or `AI_API_KEY` to client-side environment variables.
