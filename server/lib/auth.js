'use strict';
const crypto = require('crypto');

const SESSION_COOKIE = 'fomo_session';
const SESSION_DAYS = 30;

/** scrypt password hash: "scrypt$<salt hex>$<hash hex>". */
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const [algo, saltHex, hashHex] = stored.split('$');
  if (algo !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(String(password), Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

function randomId(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function otpCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim(); // our session token is plain hex, so nothing to decode
  });
  return out;
}

function sessionCookie(token, secure) {
  const attrs = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${SESSION_DAYS * 86400}`];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

function clearCookie(secure) {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

/** Creates a session document (only the token's hash is stored) and returns the raw token for the cookie. */
async function createSession(db, userId) {
  const token = randomToken();
  await db.sessions.add({ id: randomId('s'), tokenHash: sha256(token), userId, createdAt: Date.now(), expiresAt: Date.now() + SESSION_DAYS * 864e5 });
  return token;
}

async function userFromRequest(db, req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  const s = await db.sessions.get({ tokenHash: sha256(token), expiresAt: { $gt: Date.now() } });
  return s ? db.users.get({ id: s.userId }) : null;
}

async function destroySession(db, req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (token) await db.sessions.remove({ tokenHash: sha256(token) });
}

/** The account behind an email or phone. Older accounts could share a number, so a phone counts only if one account has it. */
async function findByContact(db, { email, phone } = {}) {
  if (email) return db.users.get({ email });
  if (!phone) return null;
  const list = await db.users.list({ phone: { $in: [phone, phone.replace(/^0/, '+92')] } }, { limit: 2 });
  return list.length === 1 ? list[0] : list.find((u) => u.phoneLogin) || null;
}

/** What the browser is allowed to see about the signed-in user. */
async function publicMe(db, u) {
  if (!u) return null;
  const [joined, requested] = await Promise.all([db.memberships.list({ userId: u.id }), db.joinRequests.list({ userId: u.id })]);
  return {
    id: u.id,
    name: u.name,
    email: u.email || null,
    phone: u.phone || null,
    city: u.city,
    interests: u.interests,
    role: u.role,
    phoneVerified: !!u.phoneVerified,
    emailVerified: !!u.emailVerified,
    idVerified: !!u.idVerified,
    saved: u.saved || [],
    joined: joined.map((m) => m.crewId),
    requested: requested.map((r) => r.crewId),
    prefs: u.prefs,
    payout: u.payout || null,
    createdAt: u.createdAt
  };
}

module.exports = {
  SESSION_COOKIE, hashPassword, verifyPassword, sha256, randomToken, randomId, otpCode,
  parseCookies, sessionCookie, clearCookie, createSession, userFromRequest, destroySession, findByContact, publicMe
};
