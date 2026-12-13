'use strict';

const dns = require('node:dns/promises');
const net = require('node:net');

function isPublicIpv4(address) {
  const octets = address.split('.').map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = octets;
  const reserved = a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && [0, 2, 168].includes(b)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113);
  return !reserved;
}

function isPublicAddress(address, family) {
  if (family === 4 || net.isIPv4(address)) return isPublicIpv4(address);
  const normalized = String(address).toLowerCase().split('%')[0];
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice(7);
    return net.isIPv4(mapped) && isPublicIpv4(mapped);
  }
  // Public IPv6 unicast currently uses 2000::/3. Reject documentation and transition ranges.
  return /^2[0-9a-f]{3}:|^3[0-9a-f]{3}:/i.test(normalized) &&
    !/^2001:(?:0|db8|10|20)(?::|$)/i.test(normalized);
}

async function validatePublicHttps(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('URL is invalid.'); }
  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || !hostname || net.isIP(hostname) ||
      hostname === 'localhost' || /\.(?:local|internal|localhost)$/i.test(hostname)) {
    throw new Error('Only public HTTPS media URLs are supported.');
  }
  const addresses = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((item) => !isPublicAddress(item.address, item.family))) {
    throw new Error('The URL resolves to a non-public address.');
  }
  return url;
}

async function safeFetch(value, options = {}, config = {}) {
  const timeoutMs = Math.max(1000, Math.min(60_000, Number(config.timeoutMs) || 15_000));
  const maxRedirects = Math.max(0, Math.min(5, Number(config.maxRedirects) || 3));
  let url = await validatePublicHttps(value);
  for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
    const response = await fetch(url, {
      ...options,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get('location');
    await response.body?.cancel().catch(() => {});
    if (!location || redirects === maxRedirects) throw new Error('The media URL has too many or invalid redirects.');
    url = await validatePublicHttps(new URL(location, url).href);
  }
  throw new Error('The media URL has too many redirects.');
}

async function readLimited(response, maxBytes) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error('Media exceeds the size limit.');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Media provider returned an empty response.');
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error('Media exceeds the size limit.');
    }
    chunks.push(Buffer.from(value));
  }
  if (!size) throw new Error('Media provider returned an empty response.');
  return Buffer.concat(chunks, size);
}

async function readJsonLimited(response, maxBytes = 2 * 1024 * 1024) {
  const buffer = await readLimited(response, maxBytes);
  try { return JSON.parse(buffer.toString('utf8')); }
  catch { throw new Error('Provider returned invalid JSON.'); }
}

module.exports = { isPublicAddress, validatePublicHttps, safeFetch, readLimited, readJsonLimited };
