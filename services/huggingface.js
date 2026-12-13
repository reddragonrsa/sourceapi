'use strict';

let clientPromise;
const DEFAULT_TIMEOUT_MS = 45_000;

class AIError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function timeoutMs() {
  const value = Number(process.env.AI_TIMEOUT_MS);
  return Number.isFinite(value) && value >= 1000 && value <= 120_000 ? value : DEFAULT_TIMEOUT_MS;
}

async function getClient() {
  if (!process.env.HF_TOKEN) {
    throw new AIError(503, 'AI_NOT_CONFIGURED', 'Hugging Face is not configured on this server.');
  }
  if (!clientPromise) {
    clientPromise = import('@huggingface/inference').then(({ InferenceClient }) =>
      new InferenceClient(process.env.HF_TOKEN, { retry_on_error: false })
    ).catch((error) => {
      clientPromise = undefined;
      throw error;
    });
  }
  return clientPromise;
}

async function withTimeout(callback) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs());
  try {
    return await callback(controller.signal);
  } catch (error) {
    if (controller.signal.aborted || error?.name === 'AbortError') {
      throw new AIError(504, 'AI_TIMEOUT', 'The AI provider did not respond before the timeout.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function providerOptions() {
  const provider = process.env.HF_PROVIDER || 'auto';
  return provider === 'auto' ? {} : { provider };
}

async function chatCompletion({ model, messages, maxTokens = 600, temperature = 0.35 }) {
  return withTimeout(async (signal) => {
    const client = await getClient();
    return client.chatCompletion({
      model,
      ...providerOptions(),
      messages,
      max_tokens: maxTokens,
      temperature
    }, { signal });
  });
}

async function generateImage(prompt) {
  return withTimeout(async (signal) => {
    const client = await getClient();
    return client.textToImage({
      model: process.env.HF_IMAGE_MODEL || 'black-forest-labs/FLUX.1-schnell',
      ...providerOptions(),
      inputs: prompt
    }, { signal });
  });
}

async function createEmbeddings(inputs) {
  return withTimeout(async (signal) => {
    const client = await getClient();
    return client.featureExtraction({
      model: process.env.HF_EMBEDDING_MODEL || 'intfloat/multilingual-e5-large-instruct',
      ...providerOptions(),
      inputs
    }, { signal });
  });
}

function completionText(result) {
  const text = result?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) {
    throw new AIError(502, 'INVALID_PROVIDER_RESPONSE', 'The AI provider returned an empty response.');
  }
  return text;
}

function mapProviderError(error) {
  if (error instanceof AIError) return error;
  const providerStatus = Number(error?.status || error?.statusCode);
  if (providerStatus === 401 || providerStatus === 403) {
    return new AIError(503, 'HF_AUTH_FAILED', 'The server Hugging Face token is invalid or lacks Inference Providers permission.');
  }
  if (providerStatus === 402) {
    return new AIError(503, 'HF_CREDITS_REQUIRED', 'Hugging Face inference credits are unavailable. Check billing and account credits.');
  }
  if (providerStatus === 429) {
    return new AIError(429, 'HF_RATE_LIMITED', 'The model provider is rate-limiting requests. Retry later.');
  }
  if (providerStatus === 503) {
    return new AIError(503, 'HF_MODEL_UNAVAILABLE', 'The selected model or inference provider is temporarily unavailable.');
  }
  console.warn('[ai] provider request failed', { name: error?.name, providerStatus: providerStatus || null });
  return new AIError(502, 'AI_PROVIDER_ERROR', 'The AI provider request failed.');
}

module.exports = {
  AIError,
  chatCompletion,
  completionText,
  createEmbeddings,
  generateImage,
  mapProviderError
};
