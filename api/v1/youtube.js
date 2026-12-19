'use strict';

const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const router = express.Router();

const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const INFO_TIMEOUT = 45000;
const DOWNLOAD_TIMEOUT = 15 * 60 * 1000;

function clean(value, max = 200) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
}

function validateUrl(value) {
  let parsed;
  try { parsed = new URL(String(value || '').trim()); }
  catch (_) { throw new Error('Provide a valid YouTube video URL.'); }
  if (parsed.protocol !== 'https:' || !YT_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error('Only HTTPS YouTube video URLs are supported.');
  }
  return parsed.href;
}

function ytDlp(args, timeout) {
  return new Promise((resolve, reject) => {
    const candidates = [
      { command: process.env.YT_DLP_COMMAND || 'yt-dlp', prefix: [] },
      { command: process.env.PYTHON_COMMAND || 'python3', prefix: ['-m', 'yt_dlp'] }
    ];
    let candidate = 0;
    function runNext(lastError) {
      if (candidate >= candidates.length) return reject(new Error('yt-dlp is unavailable. Install it on the panel: python3 -m pip install -U yt-dlp. ' + clean(lastError?.message)));
      const current = candidates[candidate++];
      let child;
      try { child = spawn(current.command, [...current.prefix, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (error) { return runNext(error); }
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('yt-dlp timed out.'));
      }, timeout);
      child.stdout.on('data', chunk => { stdout += chunk.toString(); if (stdout.length > 8 * 1024 * 1024) child.kill('SIGKILL'); });
      child.stderr.on('data', chunk => { stderr += chunk.toString(); if (stderr.length > 12000) stderr = stderr.slice(-12000); });
      child.on('error', error => { clearTimeout(timer); runNext(error); });
      child.on('close', code => {
        clearTimeout(timer);
        if (code === 0) resolve(stdout.trim());
        else if (candidate < candidates.length && /not found|ENOENT/i.test(stderr)) runNext(new Error(stderr));
        else reject(new Error(clean(stderr || 'yt-dlp exited with code ' + code, 1000)));
      });
    }
    runNext();
  });
}

router.get('/', async (req, res) => {
  let url;
  try { url = validateUrl(req.query.url); }
  catch (error) { return res.status(400).json({ success: false, error: error.message }); }

  const action = String(req.query.action || 'info').toLowerCase();
  if (action === 'info') {
    try {
      const raw = await ytDlp(['--no-warnings', '--no-playlist', '--dump-single-json', '--skip-download', url], INFO_TIMEOUT);
      const info = JSON.parse(raw);
      const qualities = [...new Set((info.formats || []).map(format => Number(format.height)).filter(height => Number.isFinite(height) && height > 0))].sort((a, b) => a - b);
      return res.json({
        success: true,
        provider: 'yt-dlp',
        video: {
          id: clean(info.id, 80),
          title: clean(info.title, 250),
          uploader: clean(info.uploader, 150),
          duration: Number(info.duration) || null,
          thumbnail: info.thumbnail || null,
          webpageUrl: info.webpage_url || url,
          availableQualities: qualities,
          default: { quality: 'best' }
        }
      });
    } catch (error) {
      return res.status(502).json({ success: false, error: 'YouTube info failed: ' + clean(error.message, 1000) });
    }
  }

  if (action !== 'download') return res.status(400).json({ success: false, error: 'action must be info or download.' });
  const type = String(req.query.type || 'video').toLowerCase();
  if (!['video', 'audio'].includes(type)) return res.status(400).json({ success: false, error: 'type must be video or audio.' });
  const quality = String(req.query.quality || 'best');
  if (quality !== 'best' && !/^(144|240|360|480|720|1080|1440|2160)$/.test(quality)) {
    return res.status(400).json({ success: false, error: 'Unsupported quality value.' });
  }

  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dfs-ytdlp-'));
  const output = path.join(tempDir, '%(title).120B-%(id)s.%(ext)s');
  const args = ['--no-warnings', '--no-playlist', '--no-progress', '--restrict-filenames', '--max-filesize', '100M', '-o', output];
  if (type === 'audio') {
    args.push('-x', '--audio-format', 'mp3', '--audio-quality', '0');
  } else {
    const format = quality === 'best'
      ? 'bestvideo+bestaudio/best'
      : 'bestvideo[height<=' + quality + ']+bestaudio/best[height<=' + quality + ']';
    args.push('-f', format, '--merge-output-format', 'mp4');
  }
  args.push(url);

  try {
    await ytDlp(args, DOWNLOAD_TIMEOUT);
    const entries = await fs.promises.readdir(tempDir);
    const fileName = entries.find(name => !name.endsWith('.part') && !name.endsWith('.ytdl'));
    if (!fileName) throw new Error('yt-dlp finished but no media file was produced.');
    const filePath = path.join(tempDir, fileName);
    const stat = await fs.promises.stat(filePath);
    if (!stat.size || stat.size > MAX_FILE_BYTES) throw new Error('Media file is empty or exceeds the 100 MB bot upload limit.');
    res.setHeader('Content-Type', type === 'audio' ? 'audio/mpeg' : 'video/mp4');
    res.setHeader('Content-Disposition', 'attachment; filename="' + clean(fileName, 180).replace(/["\\\\]/g, '_') + '"');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('X-DFS-Provider', 'yt-dlp');
    const stream = fs.createReadStream(filePath);
    stream.on('error', error => { if (!res.headersSent) res.status(500).json({ success: false, error: clean(error.message) }); else res.destroy(error); });
    stream.on('close', () => fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {}));
    res.on('close', () => { stream.destroy(); fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {}); });
    stream.pipe(res);
  } catch (error) {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    return res.status(502).json({ success: false, error: 'YouTube download failed: ' + clean(error.message, 1000) });
  }
});

module.exports = router;
