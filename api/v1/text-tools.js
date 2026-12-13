'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { requireAIKey } = require('./auth');
const hf = require('../../services/huggingface');

const router = express.Router();
const limit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
router.use(requireAIKey, limit);

function inputText(req, res) {
  const input = req.body?.text;
  const max = Math.min(50_000, Math.max(100, Number(process.env.AI_MAX_INPUT_CHARS) || 10_000));
  if (typeof input !== 'string' || !input.trim()) { res.status(400).json({ success: false, error: { code: 'INVALID_INPUT', message: 'text must be a non-empty string.' } }); return null; }
  if (input.length > max) { res.status(413).json({ success: false, error: { code: 'INPUT_TOO_LARGE', message: 'text exceeds the permitted length.' } }); return null; }
  return input.trim();
}

async function runTask(res, task, input, extra = {}) {
  try {
    const instructions = {
      summarize: 'Summarize accurately. Preserve key names, dates and qualifications. Do not add facts.',
      translate: `Translate into ${extra.targetLanguage}. Preserve meaning and tone. Return only the translation.`,
      rewrite: `Rewrite in this style: ${extra.style || 'clear natural language'}. Preserve meaning and facts.`,
      grammar: 'Correct grammar, spelling and punctuation while preserving meaning. Return only corrected text.',
      classify: `Classify using only these labels: ${JSON.stringify(extra.labels)}. Return JSON with label set to exactly one supplied label and a brief reason.`
    };
    if (!instructions[task]) return res.status(400).json({ success: false, error: { code: 'UNSUPPORTED_TASK', message: 'Unsupported text task.' } });
    const model = process.env.HF_CHAT_MODEL || 'Qwen/Qwen3-30B-A3B-Instruct-2507';
    const result = await hf.chatCompletion({ model, maxTokens: task === 'summarize' ? 600 : task === 'classify' ? 300 : 1200, messages: [{ role: 'system', content: instructions[task] }, { role: 'user', content: input }] });
    const output = hf.completionText(result);
    if (task === 'classify') {
      let classification;
      try { classification = JSON.parse(output.replace(/^```(?:json)?\s*|\s*```$/g, '').trim()); } catch {}
      if (!classification || !extra.labels.includes(classification.label)) return res.status(502).json({ success: false, error: { code: 'INVALID_CLASSIFICATION_RESPONSE', message: 'The model did not return one of the allowed labels.' } });
      return res.json({ success: true, task, classification: { label: classification.label, reason: typeof classification.reason === 'string' ? classification.reason.slice(0, 1000) : '' }, model: result?.model || model, usage: result?.usage || null });
    }
    return res.json({ success: true, task, text: output, model: result?.model || model, usage: result?.usage || null });
  } catch (error) {
    const mapped = hf.mapProviderError(error);
    return res.status(mapped.status || 502).json({ success: false, error: { code: mapped.code || 'AI_PROVIDER_ERROR', message: mapped.message || 'The AI provider request failed.' } });
  }
}

router.post('/summarize', (req, res) => { const input = inputText(req, res); if (input) return runTask(res, 'summarize', input); });
router.post('/translate', (req, res) => { const input = inputText(req, res); if (!input) return; const targetLanguage = typeof req.body?.targetLanguage === 'string' ? req.body.targetLanguage.trim().slice(0, 80) : ''; if (!targetLanguage) return res.status(400).json({ success: false, error: { code: 'INVALID_INPUT', message: 'targetLanguage is required.' } }); return runTask(res, 'translate', input, { targetLanguage }); });
router.post('/rewrite', (req, res) => { const input = inputText(req, res); if (!input) return; const style = typeof req.body?.style === 'string' ? req.body.style.trim().slice(0, 300) : ''; return runTask(res, 'rewrite', input, { style }); });
router.post('/grammar', (req, res) => { const input = inputText(req, res); if (input) return runTask(res, 'grammar', input); });
router.post('/classify', (req, res) => {
  const input = inputText(req, res);
  if (!input) return;
  let labels = req.body?.labels;
  if (!Array.isArray(labels) || labels.length < 2 || labels.length > 20 || labels.some((label) => typeof label !== 'string' || !label.trim() || label.length > 100)) return res.status(400).json({ success: false, error: { code: 'INVALID_LABELS', message: 'labels must contain 2 to 20 short strings.' } });
  labels = [...new Set(labels.map((label) => label.trim()))];
  if (labels.length < 2) return res.status(400).json({ success: false, error: { code: 'INVALID_LABELS', message: 'labels must contain at least two distinct values.' } });
  return runTask(res, 'classify', input, { labels });
});
router.post('/extract', (req, res) => {
  const input = inputText(req, res);
  if (!input) return;
  const kind = req.body?.kind || 'urls';
  const patterns = {
    urls: /https?:\/\/[^\s<>"']+/gi,
    emails: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
    hashtags: /#[\p{L}\p{N}_]+/gu,
    mentions: /@[A-Z0-9_]{1,30}/gi
  };
  if (!patterns[kind]) return res.status(400).json({ success: false, error: { code: 'UNSUPPORTED_KIND', message: 'kind must be urls, emails, hashtags or mentions.' } });
  const matches = [...new Set(input.match(patterns[kind]) || [])];
  return res.json({ success: true, kind, count: matches.length, results: matches });
});
router.post('/stats', (req, res) => {
  const input = inputText(req, res);
  if (!input) return;
  const words = input.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) || [];
  return res.json({ success: true, characters: input.length, charactersNoWhitespace: input.replace(/\s/g, '').length, words: words.length, lines: input.split(/\r?\n/).length, sentences: (input.match(/[.!?]+(?:\s|$)/g) || []).length });
});

module.exports = router;
