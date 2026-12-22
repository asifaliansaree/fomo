'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { HttpError } = require('./validate');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; ')
};

const acceptsGzip = (req) => /\bgzip\b/.test(String((req && req.headers['accept-encoding']) || ''));

function sendJson(res, status, body, headers = {}) {
  let payload = Buffer.from(JSON.stringify(body));
  const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding', ...SECURITY_HEADERS, ...headers };
  if (payload.length > 1400 && acceptsGzip(res.req)) { payload = zlib.gzipSync(payload); head['Content-Encoding'] = 'gzip'; }
  res.writeHead(status, head);
  res.end(payload);
}

function sendError(res, err) {
  if (err instanceof HttpError) {
    return sendJson(res, err.status, { error: { code: err.code, message: err.message, fields: err.fields } });
  }
  console.error(err);
  return sendJson(res, 500, { error: { code: 'server_error', message: 'Something went wrong on our side. Try again.' } });
}

function readJson(req, limitBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers['content-type'] || '');
    const emptyBody = !req.headers['transfer-encoding'] && (req.headers['content-length'] === undefined || req.headers['content-length'] === '0');
    if (!type && emptyBody) { req.resume(); return resolve({}); }
    if (!type.startsWith('application/json')) {
      return reject(new HttpError(415, 'unsupported_media_type', 'Send JSON with Content-Type: application/json.'));
    }
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limitBytes) {
        reject(new HttpError(413, 'too_large', 'That request is too large.'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch (e) { return reject(new HttpError(400, 'bad_json', 'The request body is not valid JSON.')); }
      // "null", "[]" and "5" are valid JSON too, but every route expects named fields.
      if (!body || typeof body !== 'object' || Array.isArray(body)) return reject(new HttpError(400, 'bad_json', 'The request body must be a JSON object.'));
      resolve(body);
    });
    req.on('error', reject);
  });
}

/** Sliding-window rate limiter kept in memory (per process). */
function rateLimiter(limit, windowMs) {
  const hits = new Map();
  return function check(key) {
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    list.push(now);
    hits.set(key, list);
    if (list.length > limit) throw new HttpError(429, 'rate_limited', 'Too many attempts. Wait a minute and try again.');
  };
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.woff2': 'font/woff2'
};

/** Decodes one part of a URL. Broken escapes such as "%E0%A4%A" are the caller's mistake, so they get a 400. */
function decodePart(s) {
  let out;
  try { out = decodeURIComponent(s); } catch (e) { out = '\0'; }
  if (out.includes('\0')) throw new HttpError(400, 'bad_url', 'That web address is not valid.');
  return out;
}

/** Compressed copies of static files, kept until the file changes. Text shrinks to about a quarter. */
const zipCache = new Map();
function zipped(file, buf) {
  const old = zipCache.get(file);
  if (old && old.raw.equals(buf)) return old.gz;
  const gz = zlib.gzipSync(buf);
  zipCache.set(file, { raw: buf, gz });
  return gz;
}

/** Serves files from publicDir. Paths without an extension fall back to index.html (client-side routing). */
function serveStatic(publicDir, req, res) {
  let rel = decodePart(req.url.split('?')[0]);
  if (rel.endsWith('/')) rel += 'index.html';
  const ext = path.extname(rel);
  const target = path.resolve(publicDir, '.' + (ext ? rel : '/index.html'));
  if (!target.startsWith(path.resolve(publicDir) + path.sep)) {
    res.writeHead(403, SECURITY_HEADERS); return res.end('Forbidden');
  }
  fs.readFile(target, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      return res.end('Not found');
    }
    const type = TYPES[path.extname(target)] || 'application/octet-stream';
    const cache = type.startsWith('text/html') ? 'no-cache' : 'public, max-age=300';
    const head = { 'Content-Type': type, 'Cache-Control': cache, ...SECURITY_HEADERS };
    if (/^(text|application|image\/svg)/.test(type)) {
      head.Vary = 'Accept-Encoding';
      if (acceptsGzip(req)) { buf = zipped(target, buf); head['Content-Encoding'] = 'gzip'; }
    }
    res.writeHead(200, head);
    res.end(req.method === 'HEAD' ? undefined : buf);
  });
}

module.exports = { SECURITY_HEADERS, sendJson, sendError, readJson, rateLimiter, decodePart, serveStatic };
