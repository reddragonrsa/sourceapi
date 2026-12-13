'use strict';
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const router = express.Router();

router.use(rateLimit({ windowMs: 60_000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false }));

function normalizeMessages(body) {
  const incoming = Array.isArray(body.messages) ? body.messages : (body.q || body.prompt ? [{ role: 'user', content: body.q || body.prompt }] : []);
  if (!incoming.length || incoming.length > 20) return null;
  const messages = incoming.map(item => ({
    role: ['system', 'user', 'assistant'].includes(item?.role) ? item.role : null,
    content: typeof item?.content === 'string' ? item.content.trim() : ''
  }));
  if (messages.some(item => !item.role || !item.content || item.content.length > 8000)) return null;
  if (messages.reduce((sum, item) => sum + item.content.length, 0) > 24000) return null;
  return messages;
}

router.all('/chat', async (req, res) => {
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ success: false, error: 'Method not allowed' });
  const token = process.env.HF_TOKEN || process.env.HUGGINGFACEHUB_API_TOKEN;
  const model = process.env.HF_CHAT_MODEL;
  if (!token || !model) return res.status(503).json({ success: false, code: 'AI_NOT_CONFIGURED', error: 'AI chat is not configured. Add HF_TOKEN and HF_CHAT_MODEL to the backend environment.' });
  const body = req.method === 'GET' ? { q: req.query.q } : (req.body || {});
  const messages = normalizeMessages(body);
  if (!messages) return res.status(400).json({ success: false, error: 'Provide 1–20 non-empty messages with role and content fields (or a prompt).' });

  try {
    const response = await fetch('https://router.huggingface.co/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ model, messages, max_tokens: 1024, stream: false }),
      signal: AbortSignal.timeout(45_000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return res.status(response.status === 401 || response.status === 403 ? 502 : response.status).json({ success: false, error: 'The AI provider could not complete the request.', providerStatus: response.status });
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) return res.status(502).json({ success: false, error: 'The AI provider returned an empty response.' });
    return res.json({ success: true, model: data.model || model, message: content, usage: data.usage || null });
  } catch (error) {
    console.error('HF chat request failed:', error?.name || 'request error');
    return res.status(502).json({ success: false, error: 'The AI provider is temporarily unavailable.' });
  }
});

module.exports = router;
