'use strict';

const express = require('express');
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');
const { requireAIKey } = require('./auth');
const hf = require('../../services/huggingface');

const router = express.Router();
const maxChars = () => Math.min(50_000, Math.max(100, Number(process.env.AI_MAX_INPUT_CHARS) || 10_000));
const aiLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const imageLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 1 }, fileFilter(_req, file, done) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) return done(Object.assign(new Error('Upload a JPEG, PNG or WebP image.'), { status: 415, code: 'UNSUPPORTED_IMAGE' }));
  return done(null, true);
} });

const TASKS = {
  summarize: ['Summarize the text accurately. Preserve names, dates and qualifications. Do not add facts.', 500],
  translate: ['Translate into the requested target language. Preserve meaning and tone. Return only the translation.', 1000],
  rewrite: ['Rewrite according to the requested style. Preserve meaning and do not add factual claims.', 1000],
  classify: ['Classify using only the supplied labels. Return JSON with keys label and reason. Use label "uncertain" if none fits.', 300],
  qa: ['Answer using only the supplied context. If it does not contain the answer, say so. Do not invent facts.', 700],
  grammar: ['Correct grammar, spelling and punctuation. Preserve meaning, wording and tone where possible. Return only the corrected text.', 1000]
};

function text(value, field, limit = maxChars()) {
  if (typeof value !== 'string' || !value.trim()) throw Object.assign(new Error(`${field} must be a non-empty string.`), { status: 400, code: 'INVALID_INPUT' });
  if (value.length > limit) throw Object.assign(new Error(`${field} exceeds the permitted length.`), { status: 413, code: 'INPUT_TOO_LARGE' });
  return value.trim();
}

function imageMime(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return 'image/jpeg';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function sendError(res, error) {
  if (res.headersSent) return;
  if (error instanceof multer.MulterError) {
    const tooLarge = error.code === 'LIMIT_FILE_SIZE';
    return res.status(tooLarge ? 413 : 400).json({ success: false, error: { code: tooLarge ? 'IMAGE_TOO_LARGE' : 'INVALID_UPLOAD', message: tooLarge ? 'The image must be 4 MB or smaller.' : 'The image upload is invalid.' } });
  }
  if (Number.isInteger(error.status) && error.code) {
    return res.status(error.status).json({ success: false, error: { code: error.code || 'INVALID_INPUT', message: error.message } });
  }
  const mapped = hf.mapProviderError(error);
  return res.status(mapped.status || error.status || 500).json({ success: false, error: { code: mapped.code || error.code || 'AI_ERROR', message: mapped.message || error.message } });
}

function handleUpload(req, res, next) {
  upload.single('image')(req, res, (error) => {
    if (error) return sendError(res, error);
    return next();
  });
}

router.use(requireAIKey, aiLimit);

router.post('/chat', async (req, res) => {
  try {
    const message = text(req.body?.message, 'message', 4000);
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];
    const safeHistory = history.map((turn) => {
      if (!turn || !['user', 'assistant'].includes(turn.role)) throw Object.assign(new Error('history may contain user or assistant turns only.'), { status: 400, code: 'INVALID_HISTORY' });
      return { role: turn.role, content: text(turn.content, 'history.content', 3000) };
    });
    const model = process.env.HF_CHAT_MODEL || 'Qwen/Qwen3-30B-A3B-Instruct-2507';
    const result = await hf.chatCompletion({ model, messages: [
      { role: 'system', content: 'You are RED XMD, the RedDragon RSA assistant. Be concise and helpful. Do not claim access to private accounts or live systems unless the backend supplied that data.' },
      ...safeHistory,
      { role: 'user', content: message }
    ] });
    return res.json({ success: true, text: hf.completionText(result), model: result?.model || model, usage: result?.usage || null });
  } catch (error) { return sendError(res, error); }
});

router.post('/tasks', async (req, res) => {
  try {
    const task = req.body?.task;
    if (!TASKS[task]) throw Object.assign(new Error('task must be summarize, translate, rewrite, classify, qa or grammar.'), { status: 400, code: 'UNSUPPORTED_TASK' });
    const input = text(req.body?.input, 'input');
    let instruction = TASKS[task][0];
    if (task === 'translate') instruction += ` Target language: ${text(req.body?.targetLanguage, 'targetLanguage', 80)}.`;
    if (task === 'rewrite') instruction += ` Style: ${typeof req.body?.style === 'string' ? req.body.style.slice(0, 300) : 'clear, natural language'}.`;
    let labels;
    if (task === 'classify') {
      labels = req.body?.labels;
      if (!Array.isArray(labels) || labels.length < 2 || labels.length > 20 || labels.some((x) => typeof x !== 'string' || !x.trim() || x.length > 100)) throw Object.assign(new Error('classify requires 2 to 20 short string labels.'), { status: 400, code: 'INVALID_LABELS' });
      labels = [...new Set(labels.map((label) => label.trim()))];
      if (labels.length < 2) throw Object.assign(new Error('classify requires at least two distinct labels.'), { status: 400, code: 'INVALID_LABELS' });
      instruction += ` Allowed labels: ${JSON.stringify(labels)}. Return JSON with label set to exactly one supplied label and a brief reason.`;
    }
    if (task === 'qa') instruction += `\nContext:\n${text(req.body?.context, 'context')}`;
    const model = process.env.HF_CHAT_MODEL || 'Qwen/Qwen3-30B-A3B-Instruct-2507';
    const result = await hf.chatCompletion({ model, maxTokens: TASKS[task][1], messages: [{ role: 'system', content: instruction }, { role: 'user', content: input }] });
    const output = hf.completionText(result);
    if (task === 'classify') {
      let classification;
      try { classification = JSON.parse(output.replace(/^```(?:json)?\s*|\s*```$/g, '').trim()); } catch {}
      if (!classification || !labels.includes(classification.label)) throw Object.assign(new Error('The model returned a label outside the allowed set.'), { status: 502, code: 'INVALID_CLASSIFICATION_RESPONSE' });
      return res.json({ success: true, task, classification: { label: classification.label, reason: typeof classification.reason === 'string' ? classification.reason.slice(0, 1000) : '' }, model: result?.model || model, usage: result?.usage || null });
    }
    return res.json({ success: true, task, text: output, model: result?.model || model, usage: result?.usage || null });
  } catch (error) { return sendError(res, error); }
});

router.post('/vision', handleUpload, async (req, res) => {
  try {
    if (!req.file) throw Object.assign(new Error('Attach one image in the image form field.'), { status: 400, code: 'IMAGE_REQUIRED' });
    const mime = imageMime(req.file.buffer);
    if (!mime || mime !== req.file.mimetype) throw Object.assign(new Error('Image bytes must match JPEG, PNG or WebP content.'), { status: 415, code: 'INVALID_IMAGE' });
    const prompt = typeof req.body?.prompt === 'string' && req.body.prompt.trim() ? req.body.prompt.trim().slice(0, 1000) : 'Describe this image. If it contains readable text, transcribe only text you can read confidently.';
    const model = process.env.HF_VISION_MODEL || 'google/gemma-3-4b-it';
    const result = await hf.chatCompletion({ model, maxTokens: 500, messages: [{ role: 'user', content: [
      { type: 'text', text: prompt },
      { type: 'image_url', image_url: { url: `data:${mime};base64,${req.file.buffer.toString('base64')}` } }
    ] }] });
    return res.json({ success: true, text: hf.completionText(result), model: result?.model || model, usage: result?.usage || null });
  } catch (error) { return sendError(res, error); }
});

router.post('/image', imageLimit, async (req, res) => {
  try {
    const prompt = text(req.body?.prompt, 'prompt', 1200);
    const image = await hf.generateImage(prompt);
    res.set('Cache-Control', 'no-store');
    res.type(image?.type || 'image/png').send(Buffer.from(await image.arrayBuffer()));
  } catch (error) { return sendError(res, error); }
});

router.post('/embeddings', async (req, res) => {
  try {
    const { inputs, inputType = 'passage' } = req.body || {};
    if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 32 || !['query', 'passage'].includes(inputType)) throw Object.assign(new Error('inputs must contain 1 to 32 strings and inputType must be query or passage.'), { status: 400, code: 'INVALID_INPUTS' });
    const strings = inputs.map((value) => text(value, 'inputs[]', 2000));
    const model = process.env.HF_EMBEDDING_MODEL || 'intfloat/multilingual-e5-large-instruct';
    const modelInputs = inputType === 'query' ? strings.map((value) => `Instruct: Retrieve relevant RedDragon RSA API and support information for this query.\nQuery: ${value}`) : strings;
    const embeddings = await hf.createEmbeddings(modelInputs);
    return res.json({ success: true, model, inputType, embeddings });
  } catch (error) { return sendError(res, error); }
});

module.exports = router;
