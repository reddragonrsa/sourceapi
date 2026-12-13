'use strict';

const MODULES = ['core', 'docs', 'ai', 'auto-reply', 'images', 'anime', 'text-tools', 'movies', 'youtube', 'downloaders', 'apk', 'premium'];
const f = (name, type, options = {}) => ({ name, type, required: false, ...options });
const p = (name, type, options = {}) => ({ name, type, required: true, ...options });
const json = 'application/json';

function route(id, module, path, method, description, options = {}) {
  return {
    id, module, path, method, description,
    authentication: options.authentication || { required: true, scheme: 'Bearer', acceptedCredentials: ['DFS_BOT_API_KEY'], note: 'Send Authorization: Bearer <key>.' },
    pathParameters: options.pathParameters || [],
    queryParameters: options.queryParameters || { required: [], optional: [] },
    requestBody: options.requestBody || null,
    requiredEnv: options.requiredEnv || ['DFS_BOT_API_KEY'],
    optionalEnv: options.optionalEnv || [],
    responseContentType: options.responseContentType || json,
    responseExample: options.responseExample || { success: true },
    requestExample: options.requestExample || {},
    configurationNote: options.configurationNote || ''
  };
}

const keyAuth = { required: true, scheme: 'Bearer', acceptedCredentials: ['DFS_BOT_API_KEY'], note: 'Send Authorization: Bearer <key>. The server rejects requests when the required key is not configured.' };
const aiAuth = { required: true, scheme: 'Bearer', acceptedCredentials: ['DFS_BOT_API_KEY', 'AI_API_KEY'], note: 'Send Authorization: Bearer <key>. AI routes accept the configured DFS bot key or AI key.' };
const publicAuth = { required: false, scheme: null, acceptedCredentials: [], note: 'Public endpoint; no API key is required.' };
const emptyQuery = { required: [], optional: [] };
const body = (required, optional = [], contentType = json, extra = {}) => ({ contentType, required, optional, ...extra });
const example = (request, response) => ({ request, response: { kind: 'illustrative', data: response } });

const definitions = [
  route('core.health', 'core', '/api', 'GET', 'Service status, API version, port and top-level route groups.', { authentication: publicAuth, requiredEnv: [], responseExample: { success: true, name: 'DFS API', version: '1.1.0', status: 'online', port: 6988, endpoints: ['/api/v1/modules'] }, requestExample: example({ method: 'GET', url: '/api' }, { success: true, name: 'DFS API', status: 'online', port: 6988 }) }),
  route('core.modules', 'core', '/api/v1/modules', 'GET', 'Module readiness/configuration summary; provider checks are not credentials and do not reveal secret values.', { authentication: publicAuth, requiredEnv: [], responseExample: { success: true, name: 'DFS API', total: 1, modules: [{ name: 'Anime', status: 'configured_unverified' }] }, requestExample: example({ method: 'GET', url: '/api/v1/modules' }, { success: true, modules: [{ name: 'Anime', status: 'configured_unverified' }] }) }),

  route('docs.index', 'docs', '/api/v1/docs', 'GET', 'API Explorer overview, registry schema, module list and direct-testing instructions.', { authentication: publicAuth, requiredEnv: [], responseExample: { success: true, moduleCount: MODULES.length, testing: { mode: 'direct-browser' } }, requestExample: example({ method: 'GET', url: '/api/v1/docs' }, { success: true, moduleCount: MODULES.length }) }),
  route('docs.openapi', 'docs', '/api/v1/docs/openapi.json', 'GET', 'OpenAPI 3.1 document generated from the mounted endpoint registry.', { authentication: publicAuth, requiredEnv: [], responseExample: { openapi: '3.1.0', info: { title: 'DFS API', version: '1.1.0' }, paths: {} }, requestExample: example({ method: 'GET', url: '/api/v1/docs/openapi.json' }, { openapi: '3.1.0', paths: {} }) }),
  route('docs.endpoints', 'docs', '/api/v1/docs/endpoints', 'GET', 'List all documented endpoints with examples, parameter definitions, auth and current configuration status.', { authentication: publicAuth, requiredEnv: [], responseExample: { success: true, total: 1, endpoints: [{ id: 'youtube.search', method: 'GET', path: '/api/v1/youtube/search' }] }, requestExample: example({ method: 'GET', url: '/api/v1/docs/endpoints' }, { success: true, total: 1, endpoints: [] }) }),
  route('docs.module', 'docs', '/api/v1/docs/endpoints/:module', 'GET', 'List registered routes for one known module.', { authentication: publicAuth, requiredEnv: [], pathParameters: [p('module', 'string', { enum: MODULES })], responseExample: { success: true, module: 'youtube', total: 1, endpoints: [] }, requestExample: example({ method: 'GET', url: '/api/v1/docs/endpoints/youtube' }, { success: true, module: 'youtube', endpoints: [] }) }),
  route('docs.build-url', 'docs', '/api/v1/docs/build-url', 'POST', 'Validate a registered endpoint request and build its complete URL from PUBLIC_API_BASE_URL. Does not send the request.', { authentication: publicAuth, requiredEnv: [], requestBody: body([p('endpoint', 'string', { description: 'Registered route path template, such as /api/v1/youtube/search.' }), p('method', 'string', { enum: ['GET', 'POST'] })], [f('pathParams', 'object'), f('query', 'object'), f('body', 'object'), f('files', 'array', { items: { type: 'string' } })]), responseExample: { success: true, method: 'GET', url: 'https://<configured-host>/api/v1/youtube/search?q=Adele', body: null, validation: { valid: true } }, requestExample: example({ method: 'POST', url: '/api/v1/docs/build-url', body: { endpoint: '/api/v1/youtube/search', method: 'GET', query: { q: 'Adele' } } }, { success: true, method: 'GET', url: 'https://<configured-host>/api/v1/youtube/search?q=Adele', body: null }) }),
  route('docs.validate-request', 'docs', '/api/v1/docs/validate-request', 'POST', 'Validate a request against a registered route without executing it or fetching a URL.', { authentication: publicAuth, requiredEnv: [], requestBody: body([p('endpoint', 'string'), p('method', 'string', { enum: ['GET', 'POST'] })], [f('pathParams', 'object'), f('query', 'object'), f('body', 'object'), f('files', 'array', { items: { type: 'string' } })]), responseExample: { success: true, valid: true, endpointId: 'youtube.search', method: 'GET', path: '/api/v1/youtube/search', errors: [] }, requestExample: example({ method: 'POST', url: '/api/v1/docs/validate-request', body: { endpoint: '/api/v1/youtube/search', method: 'GET', query: { q: 'Adele' } } }, { success: true, valid: true, endpointId: 'youtube.search', errors: [] }) }),

  route('ai.chat', 'ai', '/api/v1/ai/chat', 'POST', 'Chat completion with optional short user/assistant history.', { authentication: aiAuth, requiredEnv: ['HF_TOKEN'], requestBody: body([p('message', 'string', { minLength: 1, maxLength: 4000 })], [f('history', 'array', { maxItems: 8, items: { type: 'object', required: ['role', 'content'], properties: { role: { type: 'string', enum: ['user', 'assistant'] }, content: { type: 'string', minLength: 1, maxLength: 3000 } } } })]), responseExample: { success: true, text: 'Illustrative assistant reply.', model: 'configured-model', usage: null }, requestExample: example({ method: 'POST', url: '/api/v1/ai/chat', headers: { Authorization: 'Bearer <your-key>' }, body: { message: 'Explain the DFS API.' } }, { success: true, text: 'Illustrative assistant reply.', model: 'configured-model', usage: null }), configurationNote: 'Live inference requires HF_TOKEN and a working Hugging Face Inference Provider/model.' }),
  route('ai.tasks', 'ai', '/api/v1/ai/tasks', 'POST', 'Run a supported AI task: summarize, translate, rewrite, classify, QA or grammar correction.', { authentication: aiAuth, requiredEnv: ['HF_TOKEN'], requestBody: body([p('task', 'string', { enum: ['summarize', 'translate', 'rewrite', 'classify', 'qa', 'grammar'] }), p('input', 'string', { minLength: 1 })], [f('targetLanguage', 'string', { description: 'Required when task=translate.', maxLength: 80 }), f('style', 'string', { description: 'Optional rewrite style; up to 300 characters.', maxLength: 300 }), f('labels', 'array', { description: 'Required for classify: 2–20 distinct labels.', minItems: 2, maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 100 } }), f('context', 'string', { description: 'Required when task=qa.', minLength: 1 })]), responseExample: { success: true, task: 'summarize', text: 'Illustrative summary.', model: 'configured-model', usage: null }, requestExample: example({ method: 'POST', url: '/api/v1/ai/tasks', headers: { Authorization: 'Bearer <your-key>' }, body: { task: 'summarize', input: 'Long text to summarize.' } }, { success: true, task: 'summarize', text: 'Illustrative summary.', model: 'configured-model', usage: null }), configurationNote: 'Live inference requires HF_TOKEN and a working Hugging Face Inference Provider/model.' }),
  route('ai.vision', 'ai', '/api/v1/ai/vision', 'POST', 'Analyze one JPEG, PNG or WebP image with an optional prompt.', { authentication: aiAuth, requiredEnv: ['HF_TOKEN'], requestBody: body([p('image', 'binary', { description: 'One JPEG, PNG or WebP image, maximum 4 MB.' })], [f('prompt', 'string', { maxLength: 1000 })], 'multipart/form-data'), responseExample: { success: true, text: 'Illustrative image description.', model: 'configured-model', usage: null }, requestExample: example({ method: 'POST', url: '/api/v1/ai/vision', headers: { Authorization: 'Bearer <your-key>' }, body: { image: '<select-image-file>', prompt: 'Describe the image.' } }, { success: true, text: 'Illustrative image description.', model: 'configured-model', usage: null }), configurationNote: 'Live inference requires HF_TOKEN and a vision-capable configured provider/model.' }),
  route('ai.image', 'ai', '/api/v1/ai/image', 'POST', 'Generate an image from a text prompt; the successful response is image bytes, not JSON.', { authentication: aiAuth, requiredEnv: ['HF_TOKEN'], requestBody: body([p('prompt', 'string', { minLength: 1, maxLength: 1200 })]), responseContentType: 'image/png or provider image MIME type', responseExample: { contentType: 'image/png', note: 'Binary image response; no JSON body on success.' }, requestExample: example({ method: 'POST', url: '/api/v1/ai/image', headers: { Authorization: 'Bearer <your-key>' }, body: { prompt: 'A red dragon on a mountain at sunrise.' } }, { contentType: 'image/png', note: 'Binary image response.' }), configurationNote: 'Live generation requires HF_TOKEN and an available image model/provider.' }),
  route('ai.embeddings', 'ai', '/api/v1/ai/embeddings', 'POST', 'Create embeddings for one to 32 text inputs.', { authentication: aiAuth, requiredEnv: ['HF_TOKEN'], requestBody: body([p('inputs', 'array', { minItems: 1, maxItems: 32, items: { type: 'string', minLength: 1, maxLength: 2000 } })], [f('inputType', 'string', { enum: ['query', 'passage'], default: 'passage' })]), responseExample: { success: true, model: 'configured-model', inputType: 'passage', embeddings: [[0.01, -0.02]] }, requestExample: example({ method: 'POST', url: '/api/v1/ai/embeddings', headers: { Authorization: 'Bearer <your-key>' }, body: { inputs: ['DFS API documentation'], inputType: 'passage' } }, { success: true, model: 'configured-model', inputType: 'passage', embeddings: [[0.01, -0.02]] }), configurationNote: 'Live inference requires HF_TOKEN and a working embedding model/provider.' }),

  route('auto-reply.reply', 'auto-reply', '/api/v1/auto-reply/reply', 'POST', 'Generate a short stateless WhatsApp auto-reply; bot-side auto-reply remains opt-in.', { authentication: aiAuth, requiredEnv: ['HF_TOKEN'], requestBody: body([p('message', 'string', { minLength: 1, maxLength: 2000 })], [f('history', 'array', { maxItems: 4, items: { type: 'object', required: ['role', 'content'], properties: { role: { type: 'string', enum: ['user', 'assistant'] }, content: { type: 'string', minLength: 1, maxLength: 1200 } } } })]), responseExample: { success: true, text: 'Illustrative brief reply.', model: 'configured-model', usage: null }, requestExample: example({ method: 'POST', url: '/api/v1/auto-reply/reply', headers: { Authorization: 'Bearer <your-key>' }, body: { message: 'Are you available?' } }, { success: true, text: 'Illustrative brief reply.', model: 'configured-model', usage: null }), configurationNote: 'Live inference requires HF_TOKEN and a working Hugging Face Inference Provider/model.' }),

  route('images.search', 'images', '/api/v1/images/search', 'GET', 'Search Google Images by default; source=commons explicitly selects the Wikimedia Commons compatibility search.', { requiredEnv: ['DFS_BOT_API_KEY', 'GOOGLE_CSE_API_KEY', 'GOOGLE_CSE_ID'], queryParameters: { required: [p('q', 'string', { minLength: 2, maxLength: 120 })], optional: [f('limit', 'integer', { minimum: 1, maximum: 20, default: 10 }), f('source', 'string', { enum: ['google', 'commons'], default: 'google' })] }, responseExample: { success: true, source: 'Google Images', licenseCheckRequired: true, results: [{ pageId: 'result-id', title: 'Illustrative result', imageUrl: '/api/v1/images/file/result-id' }] }, requestExample: example({ method: 'GET', url: '/api/v1/images/search?q=red%20dragon&limit=5', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, source: 'Google Images', licenseCheckRequired: true, results: [] }), configurationNote: 'Default Google search requires GOOGLE_CSE_API_KEY and GOOGLE_CSE_ID; source=commons does not. Google CSE account eligibility is not implied.' }),
  route('images.file', 'images', '/api/v1/images/file/:pageId', 'GET', 'Safely relay an image from a current Google result or a numeric Wikimedia Commons page ID; capped at 12 MB.', { pathParameters: [p('pageId', 'string', { pattern: 'numeric Commons page ID or current Google result UUID' })], responseContentType: 'image/jpeg, image/png, image/webp, image/gif or image/avif', responseExample: { contentType: 'image/jpeg', note: 'Binary image response; error responses are JSON.' }, requestExample: example({ method: 'GET', url: '/api/v1/images/file/12345', headers: { Authorization: 'Bearer <your-key>' } }, { contentType: 'image/jpeg', note: 'Binary response.' }) }),
  route('images.page', 'images', '/api/v1/images/:pageId', 'GET', 'Get image metadata for a numeric Commons page ID or a currently cached Google result UUID.', { pathParameters: [p('pageId', 'string', { pattern: 'numeric Commons page ID or current Google result UUID' })], responseExample: { success: true, source: 'Wikimedia Commons', attributionRequired: true, image: { pageId: 12345, title: 'Illustrative image', imageUrl: 'https://upload.wikimedia.org/example.jpg' } }, requestExample: example({ method: 'GET', url: '/api/v1/images/12345', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, source: 'Wikimedia Commons', attributionRequired: true, image: { pageId: 12345 } }) }),
  route('images.generate', 'images', '/api/v1/images/generate', 'POST', 'Generate an image from a prompt; successful responses are binary image bytes.', { requiredEnv: ['DFS_BOT_API_KEY', 'HF_TOKEN'], requestBody: body([p('prompt', 'string', { minLength: 1, maxLength: 1200 })]), responseContentType: 'image/png or provider image MIME type', responseExample: { contentType: 'image/png', note: 'Binary image response; no JSON body on success.' }, requestExample: example({ method: 'POST', url: '/api/v1/images/generate', headers: { Authorization: 'Bearer <your-key>' }, body: { prompt: 'A red dragon in a forest.' } }, { contentType: 'image/png', note: 'Binary image response.' }), configurationNote: 'Live generation requires HF_TOKEN and an available image model/provider.' }),
  route('images.legacy-search', 'images', '/api/v1/image/search', 'GET', 'Legacy singular-prefix alias for image search; same parameters and behavior as /api/v1/images/search.', { requiredEnv: ['DFS_BOT_API_KEY', 'GOOGLE_CSE_API_KEY', 'GOOGLE_CSE_ID'], queryParameters: { required: [p('q', 'string', { minLength: 2, maxLength: 120 })], optional: [f('limit', 'integer', { minimum: 1, maximum: 20, default: 10 }), f('source', 'string', { enum: ['google', 'commons'], default: 'google' })] }, responseExample: { success: true, source: 'Google Images', licenseCheckRequired: true, results: [] }, requestExample: example({ method: 'GET', url: '/api/v1/image/search?q=red%20dragon', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, source: 'Google Images', results: [] }), configurationNote: 'Default Google search requires GOOGLE_CSE_API_KEY and GOOGLE_CSE_ID; source=commons does not.' }),
  route('images.legacy-file', 'images', '/api/v1/image/file/:pageId', 'GET', 'Legacy singular-prefix alias for image relay; capped at 12 MB.', { pathParameters: [p('pageId', 'string', { pattern: 'numeric Commons page ID or current Google result UUID' })], responseContentType: 'image/jpeg, image/png, image/webp, image/gif or image/avif', responseExample: { contentType: 'image/jpeg', note: 'Binary response.' }, requestExample: example({ method: 'GET', url: '/api/v1/image/file/12345', headers: { Authorization: 'Bearer <your-key>' } }, { contentType: 'image/jpeg' }) }),
  route('images.legacy-page', 'images', '/api/v1/image/:pageId', 'GET', 'Legacy singular-prefix alias for image metadata.', { pathParameters: [p('pageId', 'string', { pattern: 'numeric Commons page ID or current Google result UUID' })], responseExample: { success: true, source: 'Wikimedia Commons', attributionRequired: true, image: { pageId: 12345 } }, requestExample: example({ method: 'GET', url: '/api/v1/image/12345', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, source: 'Wikimedia Commons', image: { pageId: 12345 } }) }),
  route('images.legacy-generate', 'images', '/api/v1/image/generate', 'POST', 'Legacy singular-prefix alias for image generation; successful responses are binary image bytes.', { requiredEnv: ['DFS_BOT_API_KEY', 'HF_TOKEN'], requestBody: body([p('prompt', 'string', { minLength: 1, maxLength: 1200 })]), responseContentType: 'image/png or provider image MIME type', responseExample: { contentType: 'image/png', note: 'Binary response.' }, requestExample: example({ method: 'POST', url: '/api/v1/image/generate', headers: { Authorization: 'Bearer <your-key>' }, body: { prompt: 'A red dragon in a forest.' } }, { contentType: 'image/png' }), configurationNote: 'Live generation requires HF_TOKEN and an available image model/provider.' }),

  route('anime.search', 'anime', '/api/v1/anime/search', 'GET', 'Search AniList anime by title.', { queryParameters: { required: [p('q', 'string', { minLength: 2, maxLength: 100 })], optional: [f('page', 'integer', { minimum: 1, maximum: 10, default: 1 }), f('limit', 'integer', { minimum: 1, maximum: 25, default: 10 })] }, responseExample: { success: true, provider: 'AniList', page: 1, perPage: 10, hasNextPage: false, total: 1, results: [{ id: 1, title: { romaji: 'Illustrative anime' } }] }, requestExample: example({ method: 'GET', url: '/api/v1/anime/search?q=naruto&limit=5', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, provider: 'AniList', results: [] }) }),
  route('anime.popular', 'anime', '/api/v1/anime/popular', 'GET', 'Get popular anime from AniList.', { queryParameters: { required: [], optional: [f('page', 'integer', { minimum: 1, maximum: 10, default: 1 }), f('limit', 'integer', { minimum: 1, maximum: 25, default: 10 })] }, responseExample: { success: true, provider: 'AniList', ranking: 'popularity', results: [] }, requestExample: example({ method: 'GET', url: '/api/v1/anime/popular?page=1&limit=10', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, provider: 'AniList', ranking: 'popularity', results: [] }) }),
  route('anime.trending', 'anime', '/api/v1/anime/trending', 'GET', 'Get trending anime from AniList.', { queryParameters: { required: [], optional: [f('page', 'integer', { minimum: 1, maximum: 10, default: 1 }), f('limit', 'integer', { minimum: 1, maximum: 25, default: 10 })] }, responseExample: { success: true, provider: 'AniList', ranking: 'trending', results: [] }, requestExample: example({ method: 'GET', url: '/api/v1/anime/trending?page=1&limit=10', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, provider: 'AniList', ranking: 'trending', results: [] }) }),
  route('anime.characters', 'anime', '/api/v1/anime/:id/characters', 'GET', 'List characters associated with an AniList anime ID.', { pathParameters: [p('id', 'integer', { minimum: 1, maximum: 2147483647 })], queryParameters: { required: [], optional: [f('page', 'integer', { minimum: 1, maximum: 10, default: 1 }), f('limit', 'integer', { minimum: 1, maximum: 25, default: 10 })] }, responseExample: { success: true, provider: 'AniList', animeId: 1, results: [] }, requestExample: example({ method: 'GET', url: '/api/v1/anime/1/characters?limit=10', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, provider: 'AniList', animeId: 1, results: [] }) }),
  route('anime.episodes', 'anime', '/api/v1/anime/:id/episodes', 'GET', 'List AniList streaming episode links when present; this is not a hosted media or complete episode catalogue.', { pathParameters: [p('id', 'integer', { minimum: 1, maximum: 2147483647 })], responseExample: { success: true, provider: 'AniList', animeId: 1, catalogType: 'available streaming episode links', results: [] }, requestExample: example({ method: 'GET', url: '/api/v1/anime/1/episodes', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, provider: 'AniList', animeId: 1, results: [] }) }),
  route('anime.details', 'anime', '/api/v1/anime/:id', 'GET', 'Get AniList details for a positive anime ID.', { pathParameters: [p('id', 'integer', { minimum: 1, maximum: 2147483647 })], responseExample: { success: true, provider: 'AniList', anime: { id: 1, title: { romaji: 'Illustrative anime' } } }, requestExample: example({ method: 'GET', url: '/api/v1/anime/1', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, provider: 'AniList', anime: { id: 1 } }) }),

  route('text-tools.summarize', 'text-tools', '/api/v1/tools/summarize', 'POST', 'Summarize text with Hugging Face inference.', { authentication: aiAuth, requiredEnv: ['HF_TOKEN'], requestBody: body([p('text', 'string', { minLength: 1 })]), responseExample: { success: true, task: 'summarize', text: 'Illustrative summary.', model: 'configured-model', usage: null }, requestExample: example({ method: 'POST', url: '/api/v1/tools/summarize', headers: { Authorization: 'Bearer <your-key>' }, body: { text: 'Text to summarize.' } }, { success: true, task: 'summarize', text: 'Illustrative summary.' }), configurationNote: 'Requires HF_TOKEN for inference.' }),
  route('text-tools.translate', 'text-tools', '/api/v1/tools/translate', 'POST', 'Translate text into a requested target language with Hugging Face inference.', { authentication: aiAuth, requiredEnv: ['HF_TOKEN'], requestBody: body([p('text', 'string', { minLength: 1 }), p('targetLanguage', 'string', { minLength: 1, maxLength: 80 })]), responseExample: { success: true, task: 'translate', text: 'Illustrative translation.', model: 'configured-model', usage: null }, requestExample: example({ method: 'POST', url: '/api/v1/tools/translate', headers: { Authorization: 'Bearer <your-key>' }, body: { text: 'Good morning.', targetLanguage: 'isiXhosa' } }, { success: true, task: 'translate', text: 'Illustrative translation.' }), configurationNote: 'Requires HF_TOKEN for inference.' }),
  route('text-tools.rewrite', 'text-tools', '/api/v1/tools/rewrite', 'POST', 'Rewrite text in an optional style with Hugging Face inference.', { authentication: aiAuth, requiredEnv: ['HF_TOKEN'], requestBody: body([p('text', 'string', { minLength: 1 })], [f('style', 'string', { maxLength: 300 })]), responseExample: { success: true, task: 'rewrite', text: 'Illustrative rewrite.', model: 'configured-model', usage: null }, requestExample: example({ method: 'POST', url: '/api/v1/tools/rewrite', headers: { Authorization: 'Bearer <your-key>' }, body: { text: 'Text to rewrite.', style: 'concise' } }, { success: true, task: 'rewrite', text: 'Illustrative rewrite.' }), configurationNote: 'Requires HF_TOKEN for inference.' }),
  route('text-tools.grammar', 'text-tools', '/api/v1/tools/grammar', 'POST', 'Correct grammar, spelling and punctuation with Hugging Face inference.', { authentication: aiAuth, requiredEnv: ['HF_TOKEN'], requestBody: body([p('text', 'string', { minLength: 1 })]), responseExample: { success: true, task: 'grammar', text: 'Illustrative corrected text.', model: 'configured-model', usage: null }, requestExample: example({ method: 'POST', url: '/api/v1/tools/grammar', headers: { Authorization: 'Bearer <your-key>' }, body: { text: 'She go to school.' } }, { success: true, task: 'grammar', text: 'Illustrative corrected text.' }), configurationNote: 'Requires HF_TOKEN for inference.' }),
  route('text-tools.classify', 'text-tools', '/api/v1/tools/classify', 'POST', 'Classify text using two to 20 distinct caller-supplied labels with Hugging Face inference.', { authentication: aiAuth, requiredEnv: ['HF_TOKEN'], requestBody: body([p('text', 'string', { minLength: 1 }), p('labels', 'array', { minItems: 2, maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 100 } })]), responseExample: { success: true, task: 'classify', classification: { label: 'illustrative label', reason: 'Illustrative reason.' }, model: 'configured-model', usage: null }, requestExample: example({ method: 'POST', url: '/api/v1/tools/classify', headers: { Authorization: 'Bearer <your-key>' }, body: { text: 'A sample text.', labels: ['positive', 'negative'] } }, { success: true, task: 'classify', classification: { label: 'positive', reason: 'Illustrative reason.' } }), configurationNote: 'Requires HF_TOKEN for inference.' }),
  route('text-tools.extract', 'text-tools', '/api/v1/tools/extract', 'POST', 'Extract URLs, emails, hashtags or mentions locally from text.', { authentication: aiAuth, requiredEnv: [], requestBody: body([p('text', 'string', { minLength: 1 })], [f('kind', 'string', { enum: ['urls', 'emails', 'hashtags', 'mentions'], default: 'urls' })]), responseExample: { success: true, kind: 'urls', count: 1, results: ['https://example.com'] }, requestExample: example({ method: 'POST', url: '/api/v1/tools/extract', headers: { Authorization: 'Bearer <your-key>' }, body: { text: 'Visit https://example.com', kind: 'urls' } }, { success: true, kind: 'urls', count: 1, results: ['https://example.com'] }), configurationNote: 'Local processing; route still requires configured API authentication.' }),
  route('text-tools.stats', 'text-tools', '/api/v1/tools/stats', 'POST', 'Return deterministic character, word, line and sentence counts.', { authentication: aiAuth, requiredEnv: [], requestBody: body([p('text', 'string', { minLength: 1 })]), responseExample: { success: true, characters: 27, charactersNoWhitespace: 23, words: 5, lines: 1, sentences: 1 }, requestExample: example({ method: 'POST', url: '/api/v1/tools/stats', headers: { Authorization: 'Bearer <your-key>' }, body: { text: 'A short example sentence.' } }, { success: true, characters: 25, words: 4, lines: 1, sentences: 1 }), configurationNote: 'Local processing; route still requires configured API authentication.' }),

  route('movies.main', 'movies', '/api/v1/movies', 'GET', 'Search TMDB movies/TV series, list popular or trending titles, or fetch details by ID.', { requiredEnv: ['DFS_BOT_API_KEY', 'TMDB_API_READ_ACCESS_TOKEN'], queryParameters: { required: [], optional: [f('action', 'string', { enum: ['search', 'popular', 'trending'], default: 'search' }), f('type', 'string', { enum: ['movie', 'tv', 'all'], default: 'movie', description: 'all is supported only for trending.' }), f('q', 'string', { minLength: 2, maxLength: 120, description: 'Required for search when id is omitted.' }), f('id', 'integer', { minimum: 1, description: 'When supplied, returns details for one movie or series.' }), f('page', 'integer', { minimum: 1, maximum: 500, default: 1 }), f('period', 'string', { enum: ['day', 'week'], default: 'week', description: 'Used by trending.' })] }, responseExample: { success: true, source: 'TMDB', page: 1, totalPages: 1, results: [{ id: 1, title: 'Illustrative title', mediaType: 'movie' }] }, requestExample: example({ method: 'GET', url: '/api/v1/movies?action=search&type=movie&q=The%20Matrix', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, source: 'TMDB', page: 1, results: [] }), configurationNote: 'Requires TMDB_API_READ_ACCESS_TOKEN for provider requests.' }),

  route('youtube.inspect', 'youtube', '/api/v1/youtube/inspect', 'GET', 'Inspect an HTTP(S) YouTube URL using YouTube oEmbed metadata; this does not extract media.', { queryParameters: { required: [p('url', 'string', { format: 'uri', description: 'YouTube URL; inspection handler accepts HTTP or HTTPS and only allowlisted YouTube hosts.' })], optional: emptyQuery.optional }, responseExample: { success: true, stage: 'inspection', platform: 'youtube', videoId: 'abcdefghijk', title: 'Illustrative title', mediaDownload: { available: false } }, requestExample: example({ method: 'GET', url: '/api/v1/youtube/inspect?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabcdefghijk', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, stage: 'inspection', platform: 'youtube', videoId: 'abcdefghijk', mediaDownload: { available: false } }) }),
  route('youtube.search', 'youtube', '/api/v1/youtube/search', 'GET', 'Search YouTube and return parsed video results.', { queryParameters: { required: [p('q', 'string', { minLength: 2, maxLength: 120 })], optional: emptyQuery.optional }, responseExample: { success: true, results: [{ videoId: 'abcdefghijk', url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Illustrative video' }] }, requestExample: example({ method: 'GET', url: '/api/v1/youtube/search?q=Adele', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, results: [] }) }),
  route('youtube.download', 'youtube', '/api/v1/youtube/download', 'GET', 'Resolve an HTTPS YouTube URL to a short-lived DFS media relay URL.', { queryParameters: { required: [p('url', 'string', { format: 'uri', description: 'HTTPS YouTube watch, shorts, live, embed or youtu.be URL.' })], optional: [f('format', 'string', { enum: ['audio', 'video'], default: 'video' }), f('provider', 'string', { enum: ['ytv1', 'ytv2'], default: 'ytv1' })] }, responseExample: { success: true, title: 'Illustrative video', format: 'video', provider: 'provider-name', downloadUrl: '/api/v1/youtube/media/<expiring-token>', expiresInSeconds: 120 }, requestExample: example({ method: 'GET', url: '/api/v1/youtube/download?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabcdefghijk&format=video', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, downloadUrl: '/api/v1/youtube/media/<expiring-token>', expiresInSeconds: 120 }), configurationNote: 'Provider availability is not guaranteed; the resolver must succeed for a live result.' }),
  route('youtube.media', 'youtube', '/api/v1/youtube/media/:token', 'GET', 'Relay a resolved YouTube audio/video item; media token expires after 120 seconds and size is capped.', { pathParameters: [p('token', 'string', { pattern: 'expiring resolver token' })], responseContentType: 'audio/*, video/* or application/octet-stream', responseExample: { contentType: 'video/mp4', note: 'Binary media response; errors are JSON.' }, requestExample: example({ method: 'GET', url: '/api/v1/youtube/media/<expiring-token>', headers: { Authorization: 'Bearer <your-key>' } }, { contentType: 'video/mp4', note: 'Binary response.' }) }),

  route('downloaders.index', 'downloaders', '/api/v1/downloaders/', 'GET', 'List supported downloader platforms and route shapes.', { requiredEnv: ['DFS_BOT_API_KEY'], responseExample: { success: true, platforms: ['youtube', 'tiktok', 'instagram', 'facebook', 'x', 'twitter', 'pinterest', 'reddit', 'direct'], routes: ['/api/v1/downloaders/:platform/resolve?url=...', '/api/v1/downloaders/direct/resolve?url=...', '/api/v1/downloaders/media/:token'] }, requestExample: example({ method: 'GET', url: '/api/v1/downloaders/', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, platforms: ['youtube', 'tiktok', 'instagram', 'facebook', 'x', 'twitter', 'pinterest', 'reddit', 'direct'] }) }),
  route('downloaders.direct-resolve', 'downloaders', '/api/v1/downloaders/direct/resolve', 'GET', 'Validate and resolve a public HTTPS direct media link; DNS, redirect and private-address checks occur in the actual handler.', { requiredEnv: ['DFS_BOT_API_KEY'], queryParameters: { required: [p('url', 'string', { format: 'uri', maxLength: 2048, description: 'Public HTTPS media URL only.' })], optional: emptyQuery.optional }, responseExample: { success: true, platform: 'direct', provider: 'direct', title: 'example.mp4', downloadUrl: '/api/v1/downloaders/media/<expiring-token>', expiresInSeconds: 120 }, requestExample: example({ method: 'GET', url: '/api/v1/downloaders/direct/resolve?url=https%3A%2F%2Fexample.com%2Ffile.mp4', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, platform: 'direct', downloadUrl: '/api/v1/downloaders/media/<expiring-token>', expiresInSeconds: 120 }) }),
  route('downloaders.platform-resolve', 'downloaders', '/api/v1/downloaders/:platform/resolve', 'GET', 'Resolve an allowlisted platform URL to a short-lived DFS relay URL. Only platform hosts accepted by the downloader handler are supported.', { requiredEnv: ['DFS_BOT_API_KEY'], pathParameters: [p('platform', 'string', { enum: ['youtube', 'tiktok', 'instagram', 'facebook', 'x', 'twitter', 'pinterest', 'reddit'] })], queryParameters: { required: [p('url', 'string', { format: 'uri', maxLength: 2048 })], optional: [f('format', 'string', { enum: ['audio', 'video'], default: 'video', description: 'YouTube only.' }), f('provider', 'string', { enum: ['ytv1', 'ytv2'], default: 'ytv1', description: 'YouTube only.' })] }, responseExample: { success: true, platform: 'tiktok', title: 'Illustrative video', provider: 'provider-name', downloadUrl: '/api/v1/downloaders/media/<expiring-token>', expiresInSeconds: 120 }, requestExample: example({ method: 'GET', url: '/api/v1/downloaders/tiktok/resolve?url=https%3A%2F%2Fwww.tiktok.com%2F%40sample%2Fvideo%2F123', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, platform: 'tiktok', downloadUrl: '/api/v1/downloaders/media/<expiring-token>', expiresInSeconds: 120 }), configurationNote: 'Resolver providers are external. A registered route does not mean a platform provider is live.' }),
  route('downloaders.media', 'downloaders', '/api/v1/downloaders/media/:token', 'GET', 'Relay resolved media from an expiring token; 120-second expiry and 50 MB maximum.', { requiredEnv: ['DFS_BOT_API_KEY'], pathParameters: [p('token', 'string', { pattern: 'expiring resolver token' })], responseContentType: 'video/*, audio/*, image/* or application/octet-stream', responseExample: { contentType: 'video/mp4', note: 'Binary media response; errors are JSON.' }, requestExample: example({ method: 'GET', url: '/api/v1/downloaders/media/<expiring-token>', headers: { Authorization: 'Bearer <your-key>' } }, { contentType: 'video/mp4', note: 'Binary response.' }) }),

  route('apk.search', 'apk', '/api/v1/apk/search', 'GET', 'Search Aptoide for Android apps.', { queryParameters: { required: [p('q', 'string', { minLength: 2, maxLength: 100 })], optional: [f('limit', 'integer', { minimum: 1, maximum: 10, default: 5 })] }, responseExample: { success: true, source: 'Aptoide', query: 'whatsapp', results: [{ name: 'Illustrative app', packageName: 'com.example.app' }] }, requestExample: example({ method: 'GET', url: '/api/v1/apk/search?q=whatsapp&limit=5', headers: { Authorization: 'Bearer <your-key>' } }, { success: true, source: 'Aptoide', query: 'whatsapp', results: [] }) }),

  route('premium.page', 'premium', '/premium/', 'GET', 'Serve the existing public read-only premium/status HTML page.', { authentication: publicAuth, requiredEnv: [], responseContentType: 'text/html', responseExample: { contentType: 'text/html', note: 'HTML page.' }, requestExample: example({ method: 'GET', url: '/premium/' }, { contentType: 'text/html', note: 'HTML page.' }) }),
  route('premium.dashboard', 'premium', '/premium/api/dashboard', 'GET', 'Return read-only module readiness data for the premium/status page; secret values are omitted.', { authentication: publicAuth, requiredEnv: [], responseExample: { success: true, name: 'RedDragon RSA', access: 'public', modules: [] }, requestExample: example({ method: 'GET', url: '/premium/api/dashboard' }, { success: true, name: 'RedDragon RSA', access: 'public', modules: [] }) })
];

function getDefinitions() {
  const maxInput = Math.min(50_000, Math.max(100, Number(process.env.AI_MAX_INPUT_CHARS) || 10_000));
  return definitions.map((item) => JSON.parse(JSON.stringify(item))).map((item) => {
    for (const descriptor of [...(item.requestBody?.required || []), ...(item.requestBody?.optional || [])]) {
      if ((item.id === 'ai.tasks' && ['input', 'context'].includes(descriptor.name)) || (item.module === 'text-tools' && descriptor.name === 'text')) descriptor.maxLength = maxInput;
    }
    return item;
  });
}

function configurationFor(endpoint) {
  const required = [...new Set(endpoint.requiredEnv || [])];
  const missing = required.filter((name) => !process.env[name]);
  const acceptedCredentials = endpoint.authentication.acceptedCredentials || [];
  const authenticationConfigured = !endpoint.authentication.required || acceptedCredentials.some((name) => Boolean(process.env[name]));
  const optional = [...new Set(endpoint.optionalEnv || [])].map((name) => ({ name, configured: Boolean(process.env[name]) }));
  const status = missing.length || !authenticationConfigured ? 'requires_config' : 'configured_unverified';
  return {
    status,
    readyToAuthenticate: authenticationConfigured,
    authenticationConfigured,
    requiredEnvironment: required.map((name) => ({ name, configured: Boolean(process.env[name]) })),
    missingEnvironment: missing,
    optionalEnvironment: optional,
    note: endpoint.configurationNote || 'Configuration presence only; this status does not claim a live provider request has succeeded.'
  };
}

function getRegistry() {
  return getDefinitions().map((endpoint) => ({ ...endpoint, exampleType: 'illustrative', configuration: configurationFor(endpoint) }));
}

function normalizePath(path) {
  return String(path || '').replace(/\/$/, '') || '/';
}

function findEndpoint(pathOrId, method) {
  const normalized = normalizePath(pathOrId);
  const verb = String(method || '').toUpperCase();
  return getDefinitions().find((entry) => (entry.id === pathOrId || normalizePath(entry.path) === normalized) && entry.method === verb) || null;
}

function findConcreteEndpoint(pathname, method) {
  const normalized = normalizePath(pathname);
  const verb = String(method || '').toUpperCase();
  for (const entry of getDefinitions()) {
    if (entry.method !== verb || !entry.path.includes('/:')) continue;
    const names = [];
    const regex = new RegExp(`^${normalizePath(entry.path).split('/').map((part) => {
      if (part.startsWith(':')) { names.push(part.slice(1)); return '([^/]+)'; }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('/')}$`);
    const match = normalized.match(regex);
    if (match) return { endpoint: entry, pathParams: Object.fromEntries(names.map((name, index) => {
      const encoded = match[index + 1];
      try { return [name, decodeURIComponent(encoded)]; }
      catch { return [name, encoded]; }
    })) };
  }
  return null;
}

function fieldMap(fields = []) {
  return new Map(fields.map((field) => [field.name, field]));
}

function validateField(value, descriptor, context, errors) {
  const label = `${context}.${descriptor.name}`;
  if (descriptor.type === 'string') {
    if (typeof value !== 'string') { errors.push(`${label} must be a string.`); return; }
    if (descriptor.minLength != null && value.length < descriptor.minLength) errors.push(`${label} must be at least ${descriptor.minLength} characters.`);
    if (descriptor.maxLength != null && value.length > descriptor.maxLength) errors.push(`${label} must be no more than ${descriptor.maxLength} characters.`);
    if (descriptor.enum && !descriptor.enum.includes(value)) errors.push(`${label} must be one of: ${descriptor.enum.join(', ')}.`);
    if (descriptor.format === 'uri') {
      try { const url = new URL(value); if (!['https:', 'http:'].includes(url.protocol)) errors.push(`${label} must be an HTTP(S) URL.`); }
      catch { errors.push(`${label} must be a valid URL.`); }
    }
    if (descriptor.pattern === 'numeric Commons page ID or current Google result UUID' && !/^\d+$/.test(value) && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) errors.push(`${label} must be a numeric Commons page ID or Google result UUID.`);
    if (descriptor.pattern === 'expiring resolver token' && (!value || value.length > 128 || !/^[A-Za-z0-9_-]+$/.test(value))) errors.push(`${label} must be a valid resolver token.`);
  } else if (descriptor.type === 'integer') {
    const number = typeof value === 'number' ? value : (typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN);
    if (!Number.isSafeInteger(number)) { errors.push(`${label} must be an integer.`); return; }
    if (descriptor.minimum != null && number < descriptor.minimum) errors.push(`${label} must be at least ${descriptor.minimum}.`);
    if (descriptor.maximum != null && number > descriptor.maximum) errors.push(`${label} must be no more than ${descriptor.maximum}.`);
  } else if (descriptor.type === 'array') {
    if (!Array.isArray(value)) { errors.push(`${label} must be an array.`); return; }
    if (descriptor.minItems != null && value.length < descriptor.minItems) errors.push(`${label} must contain at least ${descriptor.minItems} items.`);
    if (descriptor.maxItems != null && value.length > descriptor.maxItems) errors.push(`${label} must contain no more than ${descriptor.maxItems} items.`);
    if (descriptor.items?.type === 'string') value.forEach((item, index) => {
      if (typeof item !== 'string' || !item.trim()) errors.push(`${label}[${index}] must be a non-empty string.`);
      else if (descriptor.items.maxLength != null && item.length > descriptor.items.maxLength) errors.push(`${label}[${index}] exceeds ${descriptor.items.maxLength} characters.`);
    });
    if (descriptor.items?.type === 'object') value.forEach((item, index) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) { errors.push(`${label}[${index}] must be an object.`); return; }
      for (const requiredName of descriptor.items.required || []) if (item[requiredName] === undefined || item[requiredName] === null) errors.push(`${label}[${index}].${requiredName} is required.`);
      for (const [name, rule] of Object.entries(descriptor.items.properties || {})) {
        if (item[name] === undefined || item[name] === null) continue;
        if (rule.type === 'string') validateField(item[name], { name, ...rule }, `${context}.${descriptor.name}[${index}]`, errors);
      }
    });
  } else if (descriptor.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) errors.push(`${label} must be an object.`);
  } else if (descriptor.type === 'binary') {
    errors.push(`${label} must be supplied as a multipart file field.`);
  }
}

function validateObject(values, fields, context, errors, requiredNames = null) {
  if (values == null) values = {};
  if (!values || typeof values !== 'object' || Array.isArray(values)) { errors.push(`${context} must be an object.`); return; }
  const map = fieldMap(fields);
  for (const name of Object.keys(values)) if (!map.has(name)) errors.push(`${context}.${name} is not a supported field.`);
  const required = requiredNames || fields.filter((item) => item.required).map((item) => item.name);
  for (const name of required) if (values[name] === undefined || values[name] === null || values[name] === '') errors.push(`${context}.${name} is required.`);
  for (const [name, value] of Object.entries(values)) if (map.has(name) && value !== undefined && value !== null) validateField(value, map.get(name), context, errors);
}

function normalizeInputs(endpoint, input) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { errors: ['Request body must be a JSON object.'] };
  const allowed = new Set(['endpoint', 'endpointId', 'method', 'pathParams', 'query', 'body', 'files']);
  for (const name of Object.keys(input)) if (!allowed.has(name)) errors.push(`request.${name} is not a supported field.`);
  if (typeof input.method !== 'string' || input.method.toUpperCase() !== endpoint.method) errors.push(`method must be ${endpoint.method}.`);
  const pathValues = input.pathParams == null ? {} : input.pathParams;
  const queryValues = input.query == null ? {} : input.query;
  const bodyValues = input.body == null ? {} : input.body;
  validateObject(pathValues, endpoint.pathParameters, 'pathParams', errors);
  validateObject(queryValues, [...endpoint.queryParameters.required, ...endpoint.queryParameters.optional], 'query', errors);

  const requiredQuery = endpoint.queryParameters.required.map((item) => item.name);
  if (endpoint.id === 'movies.main') {
    const action = queryValues.action || 'search';
    if (action === 'search' && !queryValues.id) requiredQuery.push('q');
    if (queryValues.id && !/^(?:movie|tv)$/.test(queryValues.type || 'movie')) errors.push('query.type must be movie or tv when id is supplied.');
    if (action === 'popular' && (queryValues.type || 'movie') === 'all') errors.push('query.type=all is not supported for popular lists.');
    if (action !== 'trending' && queryValues.type === 'all') errors.push('query.type=all is supported only for trending.');
  }
  for (const name of new Set(requiredQuery)) if (queryValues[name] === undefined || queryValues[name] === null || queryValues[name] === '') errors.push(`query.${name} is required.`);
  if (endpoint.id === 'ai.tasks') {
    if (bodyValues.task === 'translate') {
      if (typeof bodyValues.targetLanguage !== 'string' || !bodyValues.targetLanguage.trim()) errors.push('body.targetLanguage is required when task=translate.');
    }
    if (bodyValues.task === 'classify' && (!Array.isArray(bodyValues.labels) || new Set(bodyValues.labels).size < 2)) errors.push('body.labels must contain at least two distinct values when task=classify.');
    if (bodyValues.task === 'qa' && (typeof bodyValues.context !== 'string' || !bodyValues.context.trim())) errors.push('body.context is required when task=qa.');
  }
  if (endpoint.id === 'text-tools.classify' && Array.isArray(bodyValues.labels) && new Set(bodyValues.labels).size < 2) errors.push('body.labels must contain at least two distinct values.');

  if (endpoint.requestBody) {
    const descriptors = [...endpoint.requestBody.required, ...endpoint.requestBody.optional];
    const requiredBody = endpoint.requestBody.required.filter((item) => item.type !== 'binary').map((item) => item.name);
    validateObject(bodyValues, descriptors.filter((item) => item.type !== 'binary'), 'body', errors, requiredBody);
    const binaryRequired = endpoint.requestBody.required.filter((item) => item.type === 'binary').map((item) => item.name);
    const files = input.files == null ? [] : input.files;
    if (!Array.isArray(files) || files.some((item) => typeof item !== 'string')) errors.push('files must be an array of field names.');
    else {
      for (const name of files) if (!binaryRequired.includes(name)) errors.push(`files.${name} is not a supported upload field.`);
      for (const name of binaryRequired) if (!files.includes(name)) errors.push(`files must include required multipart field ${name}.`);
    }
  } else {
    if (Object.keys(bodyValues).length) errors.push('This endpoint does not accept a JSON body.');
    if (input.files != null && (!Array.isArray(input.files) || input.files.length)) errors.push('This endpoint does not accept uploaded files.');
  }

  const queryFields = fieldMap([...endpoint.queryParameters.required, ...endpoint.queryParameters.optional]);
  for (const [name, value] of Object.entries(queryValues)) {
    if (!queryFields.has(name)) continue;
    const field = queryFields.get(name);
    if (typeof value === 'object' || value === null) { errors.push(`query.${name} must be a scalar value.`); continue; }
    validateField(typeof value === 'number' ? String(value) : String(value), field, 'query', errors);
  }
  if (endpoint.id === 'downloaders.direct-resolve' && typeof queryValues.url === 'string') validatePublicUrl(queryValues.url, errors, 'query.url', null);
  if (endpoint.id === 'downloaders.platform-resolve' && typeof queryValues.url === 'string' && typeof pathValues.platform === 'string') validatePublicUrl(queryValues.url, errors, 'query.url', pathValues.platform);
  if (endpoint.id === 'youtube.download' && typeof queryValues.url === 'string') validatePublicUrl(queryValues.url, errors, 'query.url', 'youtube');
  if (endpoint.id === 'youtube.inspect' && typeof queryValues.url === 'string') validatePublicUrl(queryValues.url, errors, 'query.url', 'youtube', true);
  if (endpoint.id === 'movies.main' && queryValues.action && !['search', 'popular', 'trending'].includes(queryValues.action)) errors.push('query.action must be search, popular or trending.');
  if (endpoint.id === 'movies.main' && queryValues.period && !['day', 'week'].includes(queryValues.period)) errors.push('query.period must be day or week.');
  return { errors, pathParams: pathValues, query: queryValues, body: bodyValues };
}

function validatePublicUrl(value, errors, label, platform, allowHttp = false) {
  let url;
  try { url = new URL(value); } catch { errors.push(`${label} must be a valid URL.`); return; }
  const protocols = allowHttp ? ['http:', 'https:'] : ['https:'];
  if (!protocols.includes(url.protocol) || url.username || url.password || (url.port && url.port !== '443' && url.port !== '80')) errors.push(`${label} must be a public ${allowHttp ? 'HTTP(S)' : 'HTTPS'} URL without credentials or a custom port.`);
  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || /^(?:127\.|10\.|192\.168\.|169\.254\.)/.test(host) || host === '::1') errors.push(`${label} must not target a local or private host.`);
  if (platform) {
    const hosts = {
      youtube: ['youtube.com', 'youtu.be'], tiktok: ['tiktok.com'], instagram: ['instagram.com'],
      facebook: ['facebook.com', 'fb.watch'], x: ['x.com', 'twitter.com', 't.co'], twitter: ['x.com', 'twitter.com', 't.co'],
      pinterest: ['pinterest.com', 'pin.it'], reddit: ['reddit.com', 'redd.it']
    }[platform] || [];
    if (!hosts.some((domain) => host === domain || host.endsWith(`.${domain}`))) errors.push(`${label} host is not allowed for platform ${platform}.`);
  }
}

function renderPath(endpoint, pathParams) {
  let path = endpoint.path;
  for (const item of endpoint.pathParameters) {
    const raw = pathParams[item.name];
    path = path.replace(`:${item.name}`, encodeURIComponent(String(raw)));
  }
  return path;
}

function validateRequest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { valid: false, errors: ['Request body must be a JSON object.'] };
  const method = typeof input.method === 'string' ? input.method.toUpperCase() : '';
  const named = input.endpointId ? getDefinitions().find((item) => item.id === input.endpointId && item.method === method) : null;
  let endpoint = named || findEndpoint(input.endpoint, method);
  let pathParamsFromPath = {};
  if (!endpoint && typeof input.endpoint === 'string') {
    const concrete = findConcreteEndpoint(input.endpoint, method);
    if (concrete) { endpoint = concrete.endpoint; pathParamsFromPath = concrete.pathParams; }
  }
  if (!endpoint) return { valid: false, errors: ['endpoint and method must identify a registered route.'] };
  const mergedInput = { ...input, pathParams: { ...pathParamsFromPath, ...(input.pathParams || {}) } };
  const result = normalizeInputs(endpoint, mergedInput);
  return {
    valid: result.errors.length === 0,
    endpointId: endpoint.id,
    method: endpoint.method,
    path: renderPath(endpoint, result.pathParams),
    errors: result.errors,
    authRequired: endpoint.authentication.required,
    authentication: endpoint.authentication,
    configuration: configurationFor(endpoint),
    execution: { performed: false, mode: 'validation-only', note: 'No endpoint request was sent. Use the returned registered path/metadata to call the real endpoint directly from the frontend.' }
  };
}

function buildUrl(input) {
  const validation = validateRequest(input);
  if (!validation.valid) return { success: false, status: 400, validation };
  const endpoint = getDefinitions().find((item) => item.id === validation.endpointId);
  const baseValue = process.env.PUBLIC_API_BASE_URL;
  if (!baseValue) return { success: false, status: 503, error: { code: 'PUBLIC_API_BASE_URL_NOT_CONFIGURED', message: 'Set PUBLIC_API_BASE_URL on the backend before building public request URLs.' }, validation };
  let base;
  try {
    base = new URL(baseValue);
    if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error('invalid base URL');
  } catch {
    return { success: false, status: 503, error: { code: 'PUBLIC_API_BASE_URL_INVALID', message: 'PUBLIC_API_BASE_URL must be a valid HTTP(S) base URL without credentials, query or fragment.' }, validation };
  }
  const routePath = validation.path.replace(/^\//, '');
  const basePath = base.pathname.replace(/\/$/, '');
  base.pathname = `${basePath}/${routePath}`.replace(/\/+/g, '/');
  base.search = '';
  if (endpoint.method === 'GET') {
    const query = input.query || {};
    for (const [name, value] of Object.entries(query)) base.searchParams.append(name, String(value));
  }
  return {
    success: true,
    endpointId: endpoint.id,
    method: endpoint.method,
    url: base.toString(),
    body: endpoint.method === 'POST' ? (input.body || {}) : null,
    contentType: endpoint.requestBody?.contentType || null,
    headers: endpoint.authentication.required ? { Authorization: 'Bearer <your-key>' } : {},
    validation,
    execution: { performed: false, mode: 'direct-browser', note: 'URL generation does not send a request. To measure a real result, call this URL directly from the frontend and measure its HTTP response.' }
  };
}

function toOpenApiPath(path) { return path.replace(/:([A-Za-z0-9_]+)/g, '{$1}'); }

function openApiDocument() {
  const paths = {};
  for (const endpoint of getDefinitions()) {
    const openPath = toOpenApiPath(endpoint.path);
    paths[openPath] ||= {};
    const operation = {
      operationId: endpoint.id.replace(/[^A-Za-z0-9_]/g, '_'),
      tags: [endpoint.module],
      summary: endpoint.description,
      responses: { '200': endpoint.responseContentType === json
        ? { description: 'Successful JSON response; the example is illustrative, not a live test.', content: { [json]: { example: endpoint.responseExample } } }
        : { description: `Successful response: ${endpoint.responseContentType}. Examples are illustrative; binary success bodies are not JSON.` } }
    };
    if (endpoint.authentication.required) operation.security = endpoint.authentication.acceptedCredentials.includes('AI_API_KEY') ? [{ bearerAuth: [] }, { aiBearerAuth: [] }] : [{ bearerAuth: [] }];
    const parameters = [
      ...endpoint.pathParameters.map((item) => ({ ...item, in: 'path' })),
      ...endpoint.queryParameters.required.map((item) => ({ ...item, in: 'query' })),
      ...endpoint.queryParameters.optional.map((item) => ({ ...item, in: 'query' }))
    ];
    if (parameters.length) operation.parameters = parameters.map((item) => ({ name: item.name, in: item.in, required: item.in === 'path' || item.required, description: item.description, schema: { type: item.type === 'integer' ? 'integer' : item.type, ...(item.enum ? { enum: item.enum } : {}), ...(item.minimum != null ? { minimum: item.minimum } : {}), ...(item.maximum != null ? { maximum: item.maximum } : {}), ...(item.minLength != null ? { minLength: item.minLength } : {}), ...(item.maxLength != null ? { maxLength: item.maxLength } : {}) } }));
    if (endpoint.requestBody) {
      const properties = {};
      for (const item of [...endpoint.requestBody.required, ...endpoint.requestBody.optional]) properties[item.name] = { type: item.type === 'binary' ? 'string' : item.type, ...(item.type === 'binary' ? { format: 'binary' } : {}), ...(item.enum ? { enum: item.enum } : {}), ...(item.description ? { description: item.description } : {}) };
      operation.requestBody = { required: endpoint.requestBody.required.length > 0, content: { [endpoint.requestBody.contentType]: { schema: { type: 'object', properties, required: endpoint.requestBody.required.map((item) => item.name) }, example: endpoint.requestExample?.request?.body } } };
    }
    paths[openPath][endpoint.method.toLowerCase()] = operation;
  }
  return { openapi: '3.1.0', info: { title: 'DFS API', version: '1.1.0', description: 'Generated from the registered Express routes. Examples are illustrative, not live test results.' }, servers: process.env.PUBLIC_API_BASE_URL ? [{ url: process.env.PUBLIC_API_BASE_URL }] : [], paths, components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', description: 'Configured DFS_BOT_API_KEY' }, aiBearerAuth: { type: 'http', scheme: 'bearer', description: 'Configured AI_API_KEY where the route accepts it' } } } };
}

module.exports = { MODULES, getDefinitions, getRegistry, configurationFor, findEndpoint, validateRequest, buildUrl, openApiDocument, toOpenApiPath };
