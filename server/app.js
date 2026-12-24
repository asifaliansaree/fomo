'use strict';
const path = require('path');
const { Store } = require('./lib/db');
const { userFromRequest } = require('./lib/auth');
const { HttpError } = require('./lib/validate');
const { PAY_WINDOW_MS } = require('./lib/domain');
const { prepare } = require('./seed/seed');
const { createNotify } = require('./lib/notify');
const { createPlaceNames } = require('./lib/place-name');
const { isDemo, keepDemo } = require('./seed/demo');
const { sendReminders } = require('./lib/reminders');
const { sendJson, sendError, readJson, decodePart, serveStatic, SECURITY_HEADERS } = require('./lib/http');

/**
 * Connects to MongoDB and builds the request handler. Kept separate from index.js so tests can
 * start a server on a random port with a throwaway database.
 */
async function createApp(options = {}) {
  const publicDir = options.publicDir || path.join(__dirname, '..', 'public');
  const uploadsDir = options.uploadsDir || path.join(__dirname, 'uploads');
  const store = await Store.connect({ uri: options.mongoUri, dbName: options.dbName });
  let origin;
  try { origin = await prepare(store, { importFile: options.importFile }); }
  catch (err) { await store.close(); throw err; }
  const { db } = store;

  const routes = [];
  /** route(method, '/api/things/:id', handler, { auth, role, bodyLimit }) */
  function route(method, pattern, handler, opts = {}) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    routes.push({ method, re, keys, handler, opts });
  }

  const siteUrl = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');
  const deps = { store, route, uploadsDir, publicDir, siteUrl, notify: options.notify || createNotify({ siteUrl }), placeName: options.placeName || createPlaceNames() };
  require('./routes/public')(deps);
  require('./routes/auth')(deps);
  require('./routes/me')(deps);
  require('./routes/crews')(deps);
  require('./routes/bookings')(deps);
  require('./routes/host')(deps);
  require('./routes/admin')(deps);

  // Housekeeping once a minute: drop expired holds, sessions and sign-up codes and reset links, and release
  // reservations nobody paid for in time so the spot goes back on sale.
  async function housekeeping() {
    const now = Date.now();
    const over = { expiresAt: { $lte: now } };
    await Promise.all([
      db.holds.remove(over), db.sessions.remove(over), db.challenges.remove(over), db.resets.remove(over),
      db.bookings.changeAll(
        { status: 'awaiting_payment', $or: [{ createdAt: { $lte: now - PAY_WINDOW_MS } }, { whenTs: { $lte: now } }] },
        { $set: { status: 'expired', hostNote: 'No payment was marked as sent in time, so the spot was released.' }, $push: { history: { ts: now, status: 'expired', by: 'system' } } }
      )
    ]);
  }
  await housekeeping();
  if (isDemo()) await keepDemo(db);
  const remind = (now) => sendReminders(db, deps.notify, now);
  const everyMinute = () => {
    if (isDemo()) keepDemo(db).catch((err) => console.error('[demo]', err.message));
    housekeeping().catch((err) => console.error('[housekeeping]', err.message));
    remind().catch((err) => console.error('[reminder]', err.message));
  };
  const sweep = setInterval(everyMinute, 60e3);
  sweep.unref();

  async function handle(req, res) {
    try { return await respond(req, res); } catch (err) { return sendError(res, err); }
  }

  async function respond(req, res) {
    let url;
    try { url = new URL(req.url, 'http://local'); } catch (e) { throw new HttpError(400, 'bad_url', 'That web address is not valid.'); }
    const p = url.pathname;

    if (!p.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: { code: 'method_not_allowed', message: 'Method not allowed.' } });
      const special = deps.pages && deps.pages[p];
      if (special) { const out = await special(); res.writeHead(200, { 'Content-Type': out.type, ...SECURITY_HEADERS }); return res.end(out.body); }
      return serveStatic(publicDir, req, res);
    }

    const match = routes.find((r) => r.method === req.method && r.re.test(p));
    if (!match) {
      const anyMethod = routes.some((r) => r.re.test(p));
      throw new HttpError(anyMethod ? 405 : 404, anyMethod ? 'method_not_allowed' : 'not_found', anyMethod ? 'Method not allowed.' : 'No such API route.');
    }
    // Simple CSRF defence: state-changing calls must carry a custom header, which a
    // cross-site form cannot set and a cross-site fetch cannot send without CORS (which we never enable).
    if (req.method !== 'GET' && req.headers['x-fomo-client'] !== 'web') {
      throw new HttpError(403, 'csrf', 'Missing X-Fomo-Client header.');
    }
    const params = {};
    const m = p.match(match.re);
    match.keys.forEach((k, i) => { params[k] = decodePart(m[i + 1]); });
    const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readJson(req, match.opts.bodyLimit) : {};
    const user = await userFromRequest(db, req);
    if (match.opts.auth && !user) throw new HttpError(401, 'auth_required', 'Sign in to do that.');
    if (match.opts.role && (!user || user.role !== match.opts.role)) throw new HttpError(403, 'forbidden', 'Only the FOMO trust team can open this.');

    const ctx = {
      req, res, params, body, user, db,
      query: Object.fromEntries(url.searchParams),
      // Behind a host's proxy every visitor shares one address; the host names the header that holds the real one.
      ip: (process.env.CLIENT_IP_HEADER && req.headers[process.env.CLIENT_IP_HEADER.toLowerCase()]) || req.socket.remoteAddress || 'unknown',
      secure: req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted,
      headers: {}
    };
    const out = await match.handler(ctx);
    const status = (out && out.__status) || 200;
    if (out && out.__status) delete out.__status;
    return sendJson(res, status, out === undefined ? { ok: true } : out, ctx.headers);
  }

  return { handle, store, origin, housekeeping, remind, notify: deps.notify, close: () => { clearInterval(sweep); return store.close(); } };
}

module.exports = { createApp };
