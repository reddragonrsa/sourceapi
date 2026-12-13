# RED DRAGON + DFS API deployment handover

**Status: the API Explorer registry and bot downloader migration are implemented and locally tested, but DFS is not deployed.** This session has access only to the temporary Manus Sandbox. No authorized production host, public IP, deployment credentials, server `.env`, bot `.env`, or process-manager configuration is available. No deployment was attempted.

## Deployment status

- **Deployment status:** Not deployed. The only available device is the temporary sandbox; it is not an always-on production host.
- **Backend public IP:** None available.
- **Backend port:** The API still falls back to `6988`. Nothing is publicly listening on that port.
- **Base URL:** None available. Do not use the sandbox URL as a production address.
- **Health check:** No public check exists until deployment. The API will expose `GET /api` for service status and `GET /api/v1/modules` for module readiness.
- **Deployment logs / uptime / process manager:** None. No server process was started.
- **Bot port:** The bot's configured port remains `1312`.

A device inventory returned only this sandbox. Both repositories have no local `.env`, `.env.production`, or `.env.local`. The production credential variables checked in the sandbox environment are unset. No IP address, base URL, or server startup log can be supplied honestly.

## Requested handover summary

- **Deployment status:** Not deployed; a production target and deployment method are unavailable.
- **Backend public IP:** None available.
- **Backend port:** `6988` fallback preserved; not publicly listening.
- **Base URL:** None available.
- **Health-check URL:** No public URL. After deployment, use `GET https://<host>/api` and `GET https://<host>/api/v1/modules`.
- **API authentication status:** Protected route middleware requires a valid bearer key and fails closed with 503 if the required server key is unset. AI/text routes accept `AI_API_KEY` or `DFS_BOT_API_KEY`; other protected bot-facing routes require `DFS_BOT_API_KEY`. Docs, health/readiness and premium routes are public. Local auth tests pass; no live bot-to-server handshake occurred.
- **Modules with prior sandbox live checks:** AniList search returned 10 results, Aptoide search returned 5 results, and YouTube search returned 10 results in a prior sandbox smoke check on 13 December 2026. The Commons compatibility readiness probe passed. These were not requests to a deployed DFS server.
- **Modules not live-verified:** Hugging Face AI and auto-reply, Google Images, TMDB movies/series, YouTube media resolution, every social downloader resolver, and direct-media relay.
- **Server uptime/process manager:** None available.
- **Remaining blockers:** Attach or configure the production host and deployment access; configure the private keys, provider credentials and `PUBLIC_API_BASE_URL` listed below; then perform live requests against the deployed URL.

## Google image-search API status

Google's Custom Search JSON API can return web and image results as JSON, but it is closed to new customers. Existing customers have until **1 January 2027** to transition. For remaining eligible customers, the overview lists 100 free queries per day, then $5 per 1,000 queries with a 10,000-query daily cap.[1]

This project cannot be classified as an eligible existing customer from this workspace. No Google CSE API key, engine ID, Google Cloud project identifier, or account access is available. The two expected backend variables, `GOOGLE_CSE_API_KEY` and `GOOGLE_CSE_ID`, are unset. Eligibility therefore remains unknown until the owner checks the existing Google Cloud/Programmable Search Engine account.

Google's official alternatives have different scopes:

- **Programmable Search Element:** Google's Standard Search Element supports configurable site/topic search and can enable image search, but it is a client-side JavaScript search experience, not the server-side Custom Search JSON API. Google's Paid Search Element costs $5 per 1,000 ad-free queries and is itself closed to new customers.[2] [3]
- **Agent Search / Vertex AI Search:** Google's current Agent Search product is for searching a user's own websites and enterprise data, with widget and API integration. Google's site-search pages describe indexing a selected site or set of sites, not open-ended Google Images results.[1] [4] [5]
- **Cloud Vision Web Detection:** This accepts an image and returns web entities, matching or partial-match images, and pages that contain matching images. It is reverse-image/web-reference detection, not text-query Google Images search.[6]
- **Gemini Google Search grounding:** This returns a model-generated response with citations after the model searches and synthesizes results. Google's image-search grounding is documented for specific image-generation models as visual context for image generation. These features do not provide a general raw Google Images result-list API for DFS.[7] [8]

The DFS image endpoint remains configured to use Google by default and returns a configuration error without valid CSE credentials. Wikimedia Commons remains an explicit `source=commons` compatibility option. No image source was silently changed.

## Backend and bot credentials

Configure values privately in the hosting panel or secret manager. Never put them in a public repository, frontend JavaScript, or chat.

| Location | Variable | Purpose / status |
| --- | --- | --- |
| Backend | `DFS_BOT_API_KEY` | Required by protected image, anime, movie, YouTube, APK and downloader routes; they fail closed with 503 when absent. The bot uses the matching value as `DFS_API_KEY`. |
| Bot | `DFS_API_BASE_URL` | HTTPS base URL for the deployed DFS API. Not available yet. |
| Bot | `DFS_API_KEY` | Bearer credential matching backend `DFS_BOT_API_KEY`. Not configured here. |
| Backend | `HF_TOKEN` | Required for live Hugging Face inference: chat, AI text tasks, vision, image generation, embeddings and auto-reply. Not configured. |
| Backend | `AI_API_KEY` | Optional separate caller key accepted by AI and text-tool routes; it does not replace DFS auth on other protected routes. Not configured. |
| Backend | `GOOGLE_CSE_API_KEY`, `GOOGLE_CSE_ID` | Required for Google Images and usable only with an eligible existing Custom Search JSON API account. Both are absent. |
| Backend | `TMDB_API_READ_ACCESS_TOKEN` | Required for live TMDB movie and series requests. Not configured. |
| Bot | `AUTO_REPLY_ENABLED` | Defaults to `false`; set `true` only after the API key and live inference configuration are ready. |
| Backend / bot | `PORT` | Preserve API fallback `6988` and bot port `1312`; no port change was made. |
| Backend | `PUBLIC_API_BASE_URL` | Public API origin used only by the docs URL builder. Unset; complete public URLs cannot be built until configured. |

Optional Hugging Face model/provider selectors and timeout, input-size, CORS, and image user-agent settings are listed in `.env.example`. The docs registry includes six discovery/validation routes, structured metadata and configuration presence without secret values. No production values are present in this session.

## API authentication and security checks

Protected bot-facing routes use `DFS_BOT_API_KEY` and timing-safe bearer-token comparison. They return 503 if the required key is not configured and 401 for a missing or incorrect credential; a matching credential is required to proceed. AI and text-tool routes accept either `DFS_BOT_API_KEY` or `AI_API_KEY` and return 503 if neither is configured. Tests exercise absent, invalid and valid credentials. The bot client attaches `Authorization: Bearer <DFS_API_KEY>` when configured, but no live client/server exchange has been performed.

The code and fixture tests cover the following protections:

- A global `/api/` rate limit of 90 requests per minute. A production-mode local integration test confirmed 90 successful requests and a 429 response on the next request. Image search/metadata/file routes have a separate 30-per-minute limit, image generation has a 5-per-hour limit, and docs URL-building/request-validation POSTs have a 20-per-minute limit outside test mode; dedicated tests assert these limits.
- Social resolver inputs must use HTTPS and match the allowed host for TikTok, Instagram, Facebook, X/Twitter, Pinterest or Reddit. Direct media inputs must use public HTTPS. DNS lookups reject private, loopback, link-local, reserved and non-public addresses.
- Redirect targets are revalidated before fetching. Tests cover a redirect to loopback and a hostname resolving to a private address.
- Media relay tokens expire after 120 seconds. Tests cover current and expired tokens.
- Relayed files are capped at 50 MB. Tests exercise oversized media; the image relay has a separate 12 MB limit.

The rate-limit, SSRF, authentication and expiry checks are fixture/local integration tests, not tests against a deployed host. All routes protected by `requireBotApiKey` fail closed when `DFS_BOT_API_KEY` is unset. AI/text routes use their own two-key allowlist; docs routes never fetch or proxy the URLs they validate.

## Endpoint matrix

**Required DFS bot auth** means a matching `Authorization: Bearer <DFS_BOT_API_KEY>` is required; if the server key is unset the route returns 503. **AI auth** means either configured `DFS_BOT_API_KEY` or `AI_API_KEY` is accepted. **Public** routes need no caller key. **Fixture-tested** means mocked upstream responses were used; it does not mean a live provider passed.

| Method and path | Purpose and required inputs | Authentication | Test result |
| --- | --- | --- | --- |
| `GET /api` | Service name, version, status and route summary. No parameters. | Public. | Route test passed; no deployed host. |
| `GET /api/v1/modules` | Readiness/configuration snapshot. No parameters. | Public. | Fixture test passed. Prior sandbox live checks: AniList, Aptoide, YouTube search and Commons readiness only. |
| `GET /api/v1/docs` | API Explorer overview, module counts, links and browser-direct testing/security instructions. | Public. | Local route test passed; examples are illustrative, not live results. |
| `GET /api/v1/docs/openapi.json` | OpenAPI 3.1 document for registered endpoints. | Public. | Local generation/schema tests passed; no deployed host. |
| `GET /api/v1/docs/endpoints` | Full runtime-checked endpoint registry, parameters, examples, auth and secret-free configuration status. | Public. | Registry/runtime route parity test passed. |
| `GET /api/v1/docs/endpoints/:module` | Registered routes for one known module; requires a registered `module` name. | Public. | Module and unknown-module tests passed. |
| `POST /api/v1/docs/build-url` | JSON `endpoint`, `method`, optional `pathParams`, `query`, `body`, `files`; requires `PUBLIC_API_BASE_URL` to return a full URL. | Public; 20/minute docs-specific limit outside tests. | Query encoding, path filling, invalid values and missing base configuration tested; it never executes the endpoint. |
| `POST /api/v1/docs/validate-request` | JSON `endpoint`, `method`, optional `pathParams`, `query`, `body`, `files`. | Public; 20/minute docs-specific limit outside tests. | Registered-field/method validation tested; it never executes or fetches a URL. |
| `POST /api/v1/ai/chat` | Chat; JSON `message`, optional `history`. | AI auth. | Authentication, input validation and missing-configuration fixtures passed; no successful inference fixture or live Hugging Face call. |
| `POST /api/v1/ai/tasks` | AI text task; JSON `task`, `input`, and task-dependent `targetLanguage`, `style`, `labels` or `context`. | AI auth. | Input validation and missing-configuration fixtures passed; no successful inference fixture or live call. |
| `POST /api/v1/ai/vision` | Image understanding; multipart `image` (JPEG/PNG/WebP, max 4 MB), optional `prompt`. | AI auth. | MIME, image-signature and request validation fixtures passed; no successful vision inference or live call. |
| `POST /api/v1/ai/image` | Text-to-image; JSON `prompt`; returns image bytes. | AI auth. | Authentication, missing-configuration and rate-limit behavior tested; no successful generation output or live call. |
| `POST /api/v1/ai/embeddings` | Embeddings; JSON `inputs` (1–32 strings), optional `inputType` (`query` or `passage`). | AI auth. | Input validation passed; no successful embedding inference or live call. |
| `POST /api/v1/auto-reply/reply` | Stateless automatic reply; JSON `message`, optional short `history`. | AI auth. | Auth, validation and mocked inference passed. Bot auto-reply remains disabled by default. |
| `GET /api/v1/images/search` | Google image search; `q` (2–120 chars), optional `limit` (1–20). | Required DFS bot auth. | Missing CSE configuration fixture returned 503; successful result normalization and file relay are not tested. No live search. |
| `GET /api/v1/images/search?source=commons` | Explicit Wikimedia Commons compatibility search; `q`, optional `limit`. | Required DFS bot auth. | Fixture route passed; prior Commons readiness probe passed. This is not Google Images. |
| `GET /api/v1/images/:pageId` | Metadata for a current Google result ID or numeric Commons page ID. | Required DFS bot auth. | Invalid and missing-ID validation fixtures passed; no valid current Google metadata result was tested. |
| `GET /api/v1/images/file/:pageId` | Bounded image relay; current result ID or numeric Commons ID. | Required DFS bot auth. | Code caps this relay at 12 MB, but a successful or oversized image-file transfer fixture was not run. No live Google transfer. |
| `POST /api/v1/images/generate` | Text-to-image alias; JSON `prompt`; returns image bytes. | Required DFS bot auth. | Missing-configuration and 5-per-hour rate-limit behavior tested; no successful generation output or live generation. |
| `GET /api/v1/image/search`, `/api/v1/image/:pageId`, `/api/v1/image/file/:pageId`; `POST /api/v1/image/generate` | Legacy singular-prefix aliases for plural image search, metadata, relay and generation routes; same fields and behavior. | Required DFS bot auth. | Alias routes are included in the runtime registry and route-parity test; no deployed host. |
| `GET /api/v1/anime/search` | AniList search; `q` (2–100 chars), optional `page`, `limit`. | Required DFS bot auth. | Prior sandbox live request returned 10 results; validation and provider failures fixture-tested. |
| `GET /api/v1/anime/popular` | Popular anime; optional `page`, `limit`. | Required DFS bot auth. | Fixture-tested; provider readiness passed previously. |
| `GET /api/v1/anime/trending` | Trending anime; optional `page`, `limit`. | Required DFS bot auth. | Fixture-tested; provider readiness passed previously. |
| `GET /api/v1/anime/:id` | Anime details; positive AniList ID. | Required DFS bot auth. | Fixture-tested; no live detail request. |
| `GET /api/v1/anime/:id/characters` | Characters for an anime; positive ID, optional `page`, `limit`. | Required DFS bot auth. | Fixture-tested; no live detail request. |
| `GET /api/v1/anime/:id/episodes` | AniList-listed streaming links; positive anime ID. This is not a complete episode catalog or hosted media. | Required DFS bot auth. | Fixture-tested; no live detail request. |
| `POST /api/v1/tools/summarize` | Summarize; JSON `text`. | AI auth. | Mock inference and validation passed; no live inference. |
| `POST /api/v1/tools/translate` | Translate; JSON `text`, `targetLanguage`. | AI auth. | Mock inference and validation passed; no live inference. |
| `POST /api/v1/tools/rewrite` | Rewrite; JSON `text`, optional `style`. | AI auth. | Mock inference and validation passed; no live inference. |
| `POST /api/v1/tools/grammar` | Grammar correction; JSON `text`. | AI auth. | Mock inference and validation passed; no live inference. |
| `POST /api/v1/tools/classify` | Classification; JSON `text`, 2–20 distinct `labels`. | AI auth. | Mock inference and validation passed; no live inference. |
| `POST /api/v1/tools/extract` | Deterministic extraction; JSON `text`, optional `kind`. | AI auth. | Local utility tests passed; no external provider needed. |
| `POST /api/v1/tools/stats` | Deterministic text counts; JSON `text`. | AI auth. | Local utility tests passed; no external provider needed. |
| `GET /api/v1/movies` | TMDB movie/series search, popular, trending or details; applicable query fields include `action`, `type`, `q`, `id`, `page`, `period`. | Required DFS bot auth; TMDB token required for provider calls. | Validation and mock results passed; no live request because token is absent. |
| `GET /api/v1/youtube/inspect` | YouTube URL/oEmbed inspection; HTTPS `url`. | Required DFS bot auth. | Validation fixture passed; no live inspection in this handover. |
| `GET /api/v1/youtube/search` | YouTube search; `q` (2–120 chars). | Required DFS bot auth. | Prior sandbox live request returned 10 results; not a deployed request. |
| `GET /api/v1/youtube/download` | Resolve YouTube audio/video; `url`, optional `format=audio|video`, `provider`. | Required DFS bot auth. | Fixture resolver and relay passed; no live media-provider call. |
| `GET /api/v1/youtube/media/:token` | Short-lived, bounded YouTube media relay. `token` from resolver. | Required DFS bot auth. | Fixture resolver and binary relay passed; YouTube token-expiry behavior was not separately tested. No live transfer. |
| `GET /api/v1/downloaders/` | Lists supported platforms and route shapes. No parameters. | Mandatory `DFS_BOT_API_KEY`; fails closed if unset. | Missing, invalid and matching-key behavior fixture-tested. |
| `GET /api/v1/downloaders/:platform/resolve` | Resolve YouTube, TikTok, Instagram, Facebook, X/Twitter, Pinterest or Reddit. Requires `url`; YouTube optionally accepts `format`, `provider`. | Mandatory `DFS_BOT_API_KEY`. | Every listed platform route was exercised with fixtures; the `twitter` alias was not separately tested. No live provider calls. |
| `GET /api/v1/downloaders/direct/resolve` | Resolve public HTTPS media; requires `url`. | Mandatory `DFS_BOT_API_KEY`. | HTTPS, DNS/private-address, redirect and provider-output fixtures passed; no live media source. |
| `GET /api/v1/downloaders/media/:token` | Short-lived, bounded downloader media relay. `token` from resolver. | Mandatory `DFS_BOT_API_KEY`. | Expiry, SSRF, media type and 50 MB limit fixtures passed; no live transfer. |
| `GET /api/v1/apk/search` | Aptoide app search; `q`, optional `limit`. | Required DFS bot auth. | Prior sandbox live request returned 5 apps; no deployed endpoint. |
| `GET /premium` | Backend-hosted status page. | Public. | Route exists; API not deployed. |
| `GET /premium/api/dashboard` | Readiness data for the status page. | Public. | Fixture status tests passed; API not deployed. |

The latest DFS backend `npm test` run passed **34 tests with 0 failures**, including syntax checks. This local suite includes docs registry/runtime route parity, OpenAPI metadata, URL building and request validation. Provider fixtures do not count as live-provider tests.

## Live-provider status

| Module | Status in this session |
| --- | --- |
| Hugging Face AI, text inference, vision, generation and embeddings | Not live-tested. `HF_TOKEN` and an AI caller key are absent. |
| Auto-reply | Request validation and a fixture inference response pass. Bot setting is `AUTO_REPLY_ENABLED=false`; no live inference. |
| Google Images | Not live-tested. A fixture confirms the default Google route returns `GOOGLE_IMAGE_NOT_CONFIGURED` when CSE credentials are absent; it does not fall back to Commons. Eligibility remains unknown. |
| Movies and series | Not live-tested. `TMDB_API_READ_ACCESS_TOKEN` is absent. |
| Anime | Prior sandbox search smoke returned 10 results from AniList. Details/episode routes are fixture-tested only. |
| APK | Prior sandbox Aptoide search smoke returned 5 results. This was not a deployed request. |
| YouTube | Prior sandbox search smoke returned 10 results. Download resolution and binary relay were not live-tested. |
| TikTok, Instagram, Facebook, X, Pinterest, Reddit and direct media | Backend resolver/relay route behavior is fixture-tested. No live provider requests or real file transfers were made. |
| Deterministic text extraction/statistics | Local tests passed; no deployed endpoint. |

## RED DRAGON bot migration and status

`plugins/social-downloaders.js` and `plugins/download.js` now use the shared `lib/dfs-downloader.js` adapter. The adapter calls a DFS resolver, accepts only an expiring DFS media path, and retrieves bytes through `dfs.getBuffer`. It does not download media directly from third-party URLs. Social command aliases are preserved: `.fb`/`.facebook`, `.instagram`/`.ig`, `.tiktok`/`.tt`, `.twitter`/`.tw`; `.x`, `.pinterest`, and `.reddit` were added. The `.download` command detects YouTube, each supported social platform, and otherwise uses the DFS direct-media resolver. The existing Downloaders menu category remains and includes the new commands.

Focused bot tests passed for all six social platform route mappings, DFS relay paths, bounded media reads, direct-media routing, YouTube routing from `.download`, menu aliases, and provider-error handling. Bot syntax checks passed for all changed modules and tests. These tests use fixtures, not live providers.

The bot's `.ai` and `.text-tools` integrations use DFS v1 routes. Private-chat auto-reply uses `POST /api/v1/auto-reply/reply` only when `AUTO_REPLY_ENABLED=true`. YouTube search/audio/video, anime, APK and movie handlers use DFS where migrated. WhatsApp-native commands such as `.ping`, `.alive`, `.promote` and `.demote` remain Baileys-local. `plugins/song.js` was not modified; SHA-256 remains `db536cf4172169210a1b9e1be31f219eebeca7f2a45aa87868e132f56ff0a2b7`.

The latest full bot `npm test` run reported **65 passed, 5 failed, and 3 skipped out of 73 tests**. The skipped tests are legacy OmegaTech cases. Failures were: `test/button-menu.test.js` expected a button payload; `test/image-themes.test.js` expected an image payload for menu and ping; two `test/music.test.js` cases expected MP3 document buffers; and `test/pairing.test.js` timed out waiting for a mocked asynchronous event. The focused DFS downloader and API integration tests passed. `npm run check` and direct syntax checks for the new adapter and downloader tests passed. Music and downloader providers have not been tested live.

## Remaining blockers and deployment steps

1. Attach the real persistent server or provide an authorized deployment integration, public hostname/IP, and deployment method. The current session can access only the sandbox.
2. Configure `DFS_BOT_API_KEY` on the API host and matching `DFS_API_KEY` plus `DFS_API_BASE_URL` on the bot host. Keep the API at port `6988` and the bot at `1312`.
3. Configure `HF_TOKEN` and an AI caller key, a valid eligible Google CSE key/engine ID if the existing project qualifies, and `TMDB_API_READ_ACCESS_TOKEN` for requested live module tests.
4. Run live authenticated requests against the deployed URL for AI/auto-reply, Google Images, TMDB movies and series, YouTube media, and each downloader platform. Record provider results and actual file transfer outcomes separately from fixture tests.
5. After deployment, provide the actual IP/domain, port, base URL, health-check responses, startup/process-manager logs, and uptime. None of those values exists in this handover.

No new commit or deployment was created in this continuation. An earlier push attempt to `reddragonrsa/sourceapi` failed with HTTP 403 for insufficient write permission; no push succeeded. `plugins/song.js` was not modified. No keys or tokens are included here.

## References

[1]: https://developers.google.com/custom-search/v1/overview "Custom Search JSON API overview"
[2]: https://developers.google.com/custom-search/docs/overview "Programmable Search Engine overview"
[3]: https://developers.google.com/custom-search/docs/paid_element "Programmable Search Element Paid API"
[4]: https://cloud.google.com/use-cases/site-search "Site search from Vertex AI Search"
[5]: https://cloud.google.com/products/gemini-enterprise-agent-platform/agent-search "Agent Search on Gemini platform"
[6]: https://docs.cloud.google.com/vision/docs/detecting-web "Detect Web entities and pages"
[7]: https://ai.google.dev/gemini-api/docs/google-search "Grounding with Google Search"
[8]: https://ai.google.dev/gemini-api/docs/image-generation "Image generation with Gemini"
