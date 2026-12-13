'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { requireAIKey } = require('./auth');
const hf = require('../../services/huggingface');

const router = express.Router();
router.use(requireAIKey, rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false }));

function validateText(value, field, max) {
  if (typeof value !== 'string' || !value.trim()) throw Object.assign(new Error(`${field} must be a non-empty string.`), { status: 400, code: 'INVALID_INPUT' });
  if (value.length > max) throw Object.assign(new Error(`${field} exceeds the ${max}-character limit.`), { status: 413, code: 'INPUT_TOO_LARGE' });
  return value.trim();
}

router.post('/reply', async (req, res) => {
  try {
    const message = validateText(req.body?.message, 'message', 2000);
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-4) : [];
    const messages = history.map((turn) => {
      if (!turn || !['user', 'assistant'].includes(turn.role)) throw Object.assign(new Error('history accepts user and assistant turns only.'), { status: 400, code: 'INVALID_HISTORY' });
      return { role: turn.role, content: validateText(turn.content, 'history.content', 1200) };
    });
    const model = process.env.HF_AUTO_REPLY_MODEL || process.env.HF_CHAT_MODEL || 'Qwen/Qwen3-30B-A3B-Instruct-2507';
    const result = await hf.chatCompletion({ model, maxTokens: 350, messages: [
      { role: 'system', content: 'You are the optional RED XMD WhatsApp auto-reply module. Reply briefly and politely to the latest message. Do not claim to be a human or to have performed actions. If the message is unsafe or asks for private data, decline briefly.' },
      ...messages,
      { role: 'user', content: message }
    ] });
    return res.json({ success: true, text: hf.completionText(result), model: result?.model || model, usage: result?.usage || null });
  } catch (error) {
    if (Number.isInteger(error.status) && error.code) return res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
    const mapped = hf.mapProviderError(error);
    return res.status(mapped.status || 502).json({ success: false, error: { code: mapped.code || 'AUTO_REPLY_FAILED', message: mapped.message || 'Auto-reply provider is temporarily unavailable.' } });
  }
});

module.exports = router;
