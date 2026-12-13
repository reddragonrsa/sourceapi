'use strict';
const express = require('express');
const QRCode = require('qrcode');
const router = express.Router();

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const styles = {
  bold: '𝐀𝐁𝐂𝐃𝐄𝐅𝐆𝐇𝐈𝐉𝐊𝐋𝐌𝐍𝐎𝐏𝐐𝐑𝐒𝐓𝐔𝐕𝐖𝐗𝐘𝐙𝐚𝐛𝐜𝐝𝐞𝐟𝐠𝐡𝐢𝐣𝐤𝐥𝐦𝐧𝐨𝐩𝐪𝐫𝐬𝐭𝐮𝐯𝐰𝐱𝐲𝐳𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕𝟖𝟗',
  italic: '𝐴𝐵𝐶𝐷𝐸𝐹𝐺𝐻𝐼𝐽𝐾𝐿𝑀𝑁𝑂𝑃𝑄𝑅𝑆𝑇𝑈𝑉𝑊𝑋𝑌𝑍𝑎𝑏𝑐𝑑𝑒𝑓𝑔𝒉𝑖𝑗𝑘𝑙𝑚𝑛𝑜𝑝𝑞𝑟𝑠𝑡𝑢𝑣𝑤𝑥𝑦𝑧0123456789',
  monospace: '𝙰𝙱𝙲𝙳𝙴𝙵𝙶𝙷𝙸𝙹𝙺𝙻𝙼𝙽𝙾𝙿𝚀𝚁𝚂𝚃𝚄𝚅𝚆𝚇𝚈𝚉𝚊𝚋𝚌𝚍𝚎𝚏𝚐𝚑𝚒𝚓𝚔𝚕𝚖𝚗𝚘𝚙𝚚𝚛𝚜𝚝𝚞𝚟𝚠𝚡𝚢𝚣𝟶𝟷𝟸𝟹𝟺𝟻𝟼𝟽𝟾𝟿'
};
const styleMap = Object.fromEntries(Object.entries(styles).map(([name, chars]) => [name, new Map(Array.from(alphabet, (char, i) => [char, Array.from(chars)[i] || char]))]));

router.get('/styletext', (req, res) => {
  const text = String(req.query.text || '');
  const style = String(req.query.style || 'bold').toLowerCase();
  if (!text.trim() || text.length > 5000) return res.status(400).json({ success: false, error: 'Text is required and must be at most 5,000 characters.' });
  let output;
  if (style === 'uppercase') output = text.toLocaleUpperCase();
  else if (style === 'lowercase') output = text.toLocaleLowerCase();
  else if (style === 'title') output = text.replace(/\b\p{L}/gu, value => value.toLocaleUpperCase());
  else if (style === 'reverse') output = Array.from(text).reverse().join('');
  else if (['bold', 'italic', 'monospace'].includes(style)) output = Array.from(text, char => styleMap[style].get(char) || char).join('');
  else return res.status(400).json({ success: false, error: 'Supported styles: bold, italic, monospace, uppercase, lowercase, title, reverse.' });
  return res.json({ success: true, text, style, output, stats: { characters: Array.from(text).length, words: text.trim().split(/\s+/).filter(Boolean).length } });
});

router.get('/qr', async (req, res) => {
  const text = String(req.query.text || '').trim();
  if (!text || text.length > 2048) return res.status(400).json({ success: false, error: 'QR text is required and must be at most 2,048 characters.' });
  try {
    const image = await QRCode.toBuffer(text, { type: 'png', width: 512, margin: 2, errorCorrectionLevel: 'M' });
    res.setHeader('Cache-Control', 'no-store');
    return res.type('png').send(image);
  } catch { return res.status(400).json({ success: false, error: 'The value could not be encoded as a QR code.' }); }
});

module.exports = router;
