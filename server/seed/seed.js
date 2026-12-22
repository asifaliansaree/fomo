'use strict';
const fs = require('fs');
const crypto = require('crypto');
const data = require('./seed-data');
const { hashPassword } = require('../lib/auth');
const { DAY } = require('../lib/time');

/**
 * Demo accounts for local development. With NODE_ENV=production the member is left out, and the admin gets
 * ADMIN_PASSWORD, or a random password that is printed once in the server log.
 */
const DEMO_USERS = [
  { email: 'admin@fomo.pk', password: 'admin12345', name: 'Trust Team', phone: '03000000000', role: 'admin', city: 'islamabad', interests: ['community'] },
  { email: 'demo@fomo.pk', password: 'demo12345', name: 'Ayan Malik', phone: '03111111111', role: 'member', city: 'islamabad', interests: ['sports', 'music', 'outdoors'] }
];

function startingAccounts() {
  if (process.env.NODE_ENV !== 'production') return DEMO_USERS;
  const admin = { ...DEMO_USERS[0], email: (process.env.ADMIN_EMAIL || DEMO_USERS[0].email).toLowerCase(), password: process.env.ADMIN_PASSWORD };
  if (!admin.password) {
    admin.password = crypto.randomBytes(9).toString('base64url');
    console.log(`[setup] Admin account ${admin.email} created with password ${admin.password}  (shown only now; set ADMIN_PASSWORD to choose your own)`);
  }
  return [admin];
}

/** The starting content, in the same shape as the old JSON file, so seeding and importing share one path. */
function buildSeed() {
  const now = Date.now();
  return {
    createdAt: now,
    hosts: data.hosts,
    events: data.events.map((e) => ({ ...e, status: 'published', source: 'seed' })),
    crews: data.crews.map((c) => ({ ...c, status: 'published', ownerId: null })),
    venues: data.venues,
    users: startingAccounts().map((u) => ({
      id: 'u_' + crypto.randomBytes(6).toString('hex'),
      email: u.email, name: u.name, phone: u.phone, passwordHash: hashPassword(u.password), role: u.role, city: u.city, interests: u.interests,
      phoneVerified: true, idVerified: u.role === 'admin', saved: [],
      prefs: { publicProfile: true, showAttendance: false, reminders: true }, createdAt: now
    })),
    messages: data.crews.map((c, i) => ({
      id: `m_${c.id}_1`, crewId: c.id, userId: null, name: data.hosts[c.hosts[0]] ? data.hosts[c.hosts[0]].name : 'Host',
      text: 'Welcome in. The next plan is listed on this page, RSVP there and say hi here.', ts: now - (i + 2) * 3600e3
    })),
    verifications: [
      { id: 'v_adab', subject: 'Adab Circle', hostId: 'h-adab', type: 'Host verification', evidence: 'Business registration and selfie (encrypted)', status: 'pending', createdAt: now - 2 * DAY }
    ]
  };
}

/** '2 weeks ago' → a timestamp, for reviews written before dates were stored properly. */
function agoToTs(when, now) {
  const m = /(\d+)\s*(day|week|month|year)/.exec(String(when || ''));
  const size = { day: 1, week: 7, month: 30, year: 365 };
  return now - (m ? Number(m[1]) * size[m[2]] : 30) * DAY;
}

/**
 * Turns the old JSON layout into one array of documents per MongoDB collection.
 * Stored totals (members, spots taken, host ratings) are left behind on purpose:
 * the server now counts real memberships, bookings and reviews instead.
 */
function toCollections(d) {
  const now = d.createdAt || Date.now();
  const list = (k) => (Array.isArray(d[k]) ? d[k] : []);
  const orderKeyOf = Object.fromEntries(Object.entries(d.orders || {}).map(([key, ref]) => [ref, key]));
  return {
    // Reference content always comes from the current seed file.
    cities: data.cities,
    areas: data.areas,
    categories: data.categories,
    refundPolicies: Object.entries(data.refundPolicies).map(([id, text]) => ({ id, text })),
    collections: data.collections.map((c, i) => ({ ...c, order: i })),
    faqs: data.faqs.map((f, i) => ({ ...f, order: i })),

    hosts: Object.entries(d.hosts || {}).map(([id, { hosted, rating, reviews, ...h }]) => ({ id, ...h })),
    events: list('events').map(({ taken, motif, ...e }) => e),
    crews: list('crews').map(({ members, motif, createdDays, ...c }) => ({ ...c, createdAt: c.createdAt || now - (createdDays || 0) * DAY })),
    venues: list('venues').map(({ reviews, ...v }) => ({ ...v, sports: v.sports || sportsOf(v.sport), source: v.source || (v.ownerId ? 'owner' : 'seed') })),
    reviews: list('venues').flatMap((v) => (v.reviews || []).map((r, i) => ({
      id: `rv_${v.id}_${i + 1}`, venueId: v.id, hostId: null, eventId: null, bookingRef: null, userId: null,
      name: r.name, rating: r.rating, text: r.text, source: 'seed', createdAt: agoToTs(r.when, now)
    }))),
    users: list('users'),
    sessions: list('sessions'),
    challenges: list('challenges'),
    memberships: list('memberships'),
    messages: list('messages'),
    holds: list('holds'),
    bookings: list('bookings').map((b) => (orderKeyOf[b.ref] ? { ...b, orderKey: orderKeyOf[b.ref] } : b)),
    reports: list('reports'),
    verifications: list('verifications'),
    venueRequests: list('venueRequests'),
    venueMessages: list('venueMessages'),
    newsletter: list('newsletter'),
    audit: list('audit')
  };
}

/** 'Futsal & cricket' → ['Futsal', 'Cricket'], so venues can be filtered by each sport they offer. */
function sportsOf(sport) {
  return String(sport || '').split(/\s*(?:&|,| and )\s*/).map((s) => s.replace(/\s+nets$/i, '').trim()).filter(Boolean).map((s) => s[0].toUpperCase() + s.slice(1));
}

/**
 * Makes sure the database is usable. On the very first run it is filled, from the old JSON data file
 * if there is one (accounts, crews and bookings are kept), otherwise with the starting content.
 * Returns 'existing', 'imported' or 'seeded'. Never overwrites anything that is already there.
 */
async function prepare(store, { importFile } = {}) {
  if (await store.ready()) { await store.ensureIndexes(); return 'existing'; }
  const used = (await store.mongo.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
  for (const name of used) {
    if (await store.mongo.collection(name).findOne({})) {
      throw new Error(`The MongoDB database "${store.name}" already holds data that fomo didn’t finish setting up (found documents in "${name}"). Use another name with MONGODB_DB=…, or run "npm run db:reset" to erase it and start again.`);
    }
  }
  const fromFile = !!importFile && fs.existsSync(importFile);
  await store.fill(toCollections(fromFile ? JSON.parse(fs.readFileSync(importFile, 'utf8')) : buildSeed()));
  return fromFile ? 'imported' : 'seeded';
}

module.exports = { prepare, buildSeed, toCollections, sportsOf, DEMO_USERS };

// npm run seed      fills an empty database and leaves a filled one alone
// npm run db:reset  erases the fomo database first, then fills it with the starting content
if (require.main === module) {
  (async () => {
    const { Store, DEFAULT_URI, DEFAULT_DB } = require('../lib/db');
    const store = await Store.connect({ uri: process.env.MONGODB_URI || DEFAULT_URI, dbName: process.env.MONGODB_DB || DEFAULT_DB });
    try {
      if (process.argv.includes('--reset')) { await store.drop(); console.log(`Erased the database "${store.name}".`); }
      const what = await prepare(store);
      console.log(what === 'existing' ? `"${store.name}" already has data, so nothing was changed. To erase it and start over: npm run db:reset` : `Added the starting content to "${store.name}".`);
    } finally { await store.close(); }
  })().catch((err) => { console.error(err.message); process.exit(1); });
}
