'use strict';
/**
 * Optional sample activity for a presentation: made-up members who join crews, chat and book plans.
 *
 *   npm run demo          adds it (running it again replaces the old set with a fresh one)
 *   npm run demo:remove   takes all of it out again
 *
 * Nothing here is a fake counter. Every row is an ordinary record the app counts like any other, marked
 * `demo: true` so it can be removed. The demo members can't log in: their passwords are random.
 */
const crypto = require('crypto');
const { hashPassword } = require('../lib/auth');
const { publishedEvents } = require('../lib/domain');
const { DAY, dayStartPk } = require('../lib/time');

const NAMES = ['Areeba Tariq', 'Hassan Qureshi', 'Mahnoor Javed', 'Bilal Aslam', 'Zoya Rehman', 'Daniyal Shah', 'Hira Naveed', 'Usman Ghani', 'Laiba Saeed', 'Saad Mirza', 'Noor Fatima', 'Taha Siddiqui',
  'Eman Khalid', 'Rayyan Butt', 'Iqra Anwar', 'Fahad Akram', 'Maryam Yousaf', 'Shayan Abbasi', 'Aiman Riaz', 'Zain Haider'];
const CHAT = ['Hi everyone, just joined!', 'Is this weekend still on?', 'Yes, same place as last time.', 'I can bring one more person.', 'What time are we meeting?', 'See you all there.'];
const TABLES = ['users', 'memberships', 'joinRequests', 'messages', 'bookings', 'events'];

async function removeDemo(db) {
  let n = 0;
  for (const t of TABLES) n += (await db[t].remove({ demo: true })).deletedCount;
  return n;
}

/** FOMO_DEMO=true: a public class demo, with sample activity and a member account anyone can use. */
const isDemo = () => process.env.FOMO_DEMO === 'true';
/** Puts the shared demo member back if it was deleted, and fresh activity once the old plans have passed. */
async function keepDemo(db, now = Date.now()) {
  const { DEMO_USERS } = require('./seed');
  const { password, ...member } = DEMO_USERS.find((u) => u.role === 'member');
  const missing = !await db.users.has({ email: member.email });
  if (missing) {
    await db.users.add({
      ...member, id: 'u_' + crypto.randomBytes(6).toString('hex'), passwordHash: hashPassword(password), phoneVerified: true, idVerified: false, saved: [],
      prefs: { publicProfile: true, showAttendance: false, reminders: false }, createdAt: now
    });
  }
  if (missing || !await db.bookings.has({ demo: true, whenTs: { $gt: now } })) await addDemo(db, now);
}

async function addDemo(db, now = Date.now()) {
  await removeDemo(db);
  const id = (prefix) => `${prefix}_demo${crypto.randomBytes(6).toString('hex')}`;
  const passwordHash = hashPassword(crypto.randomBytes(24).toString('hex'));
  const people = NAMES.map((name, i) => ({
    id: id('u'), email: `${name.toLowerCase().replace(/\s+/g, '.')}@demo.invalid`, name, phone: `030000001${String(i).padStart(2, '0')}`, passwordHash, role: 'member',
    city: i % 3 ? 'islamabad' : 'rawalpindi', interests: ['sports', 'community'], phoneVerified: true, idVerified: false, saved: [],
    prefs: { publicProfile: true, showAttendance: i % 2 === 0, reminders: false }, createdAt: now - (20 - i) * DAY, demo: true
  }));
  await db.users.addMany(people);
  /** `n` different people, starting at a different place for each list so the same faces don't lead everywhere. */
  const some = (n, from) => Array.from({ length: Math.min(n, people.length) }, (_, i) => people[(from * 7 + i) % people.length]);

  // Two listings for the demo member, so hosting, editing and the admin queue have something to show.
  const host = await db.users.get({ email: 'demo@fomo.pk' });
  if (host) {
    const listing = (key, over) => ({
      id: `demo-${key}`, city: 'islamabad', tiers: [{ id: 'general', name: 'General', price: 600, note: '' }], host: 'u:' + host.id, ownerId: host.id, crewId: null, age: 0, licensed: false,
      permit: null, permitFile: null, payout: { method: 'JazzCash', accountTitle: host.name, accountNumber: '0300 0000000', bank: '', note: 'Demo account, please don’t send money' }, lat: null, lng: null,
      refund: 'full24', tags: [], expect: [], source: 'organizer', createdAt: now - DAY, demo: true, ...over
    });
    const at = (days, hour) => { const startTs = dayStartPk(now) + days * DAY + hour * 3600e3; return { startTs, endTs: startTs + 2 * 3600e3 }; };
    await db.events.addMany([
      listing('sector-cycling', { word: 'cycling', title: 'Easy Sunday Cycling', cat: 'sports', area: 'F-9', place: 'F-9 Park, Gate 1', cap: 20, status: 'published', desc: 'A slow 15 km loop for people who have not been on a bike in a while. Helmets required.', ...at(4, 8) }),
      listing('calligraphy-basics', { word: 'calligraphy', title: 'Calligraphy Basics', cat: 'art', area: 'G-6', place: 'Community Library Hall', cap: 15, status: 'pending', desc: 'Two hours with a reed pen and ink. All materials are included and beginners are welcome.', ...at(6, 17) })
    ]);
  }

  const crews = await db.crews.list({ status: 'published' });
  for (const [i, c] of crews.entries()) {
    const members = some(6 + (i * 5) % 11, i);
    await db.memberships.addMany(members.map((u, k) => ({ crewId: c.id, userId: u.id, role: 'member', createdAt: now - (k + 1) * 36e5, demo: true })));
    await db.messages.addMany(CHAT.slice(0, 3 + i % 4).map((text, k) => ({ id: id('m'), crewId: c.id, userId: members[k].id, name: members[k].name, text, ts: now - (CHAT.length - k) * 24e5, demo: true })));
    if (c.visibility === 'Members approve') {
      const waiting = people.filter((u) => !members.includes(u)).slice(0, 2);
      await db.joinRequests.addMany(waiting.map((u) => ({ id: id('jr'), crewId: c.id, userId: u.id, name: u.name, createdAt: now - 72e5, demo: true })));
    }
  }

  const booking = (u, e, qty, status, k) => {
    const total = e.tiers[0].price * qty, createdAt = now - (k + 1) * 27e5;
    return {
      ref: 'FOMO-' + crypto.randomBytes(3).toString('hex').toUpperCase(), userId: u.id, slotKey: null, itemId: e.id, title: e.title, place: `${e.place}, ${e.area}`, whenTs: e.ts,
      line: `${e.tiers[0].name} × ${qty}`, qty, subtotal: total, refund: e.refund, type: 'event', total, contact: { name: u.name, phone: u.phone, email: u.email }, status,
      payment: total && status !== 'awaiting_payment' ? { txnId: `DEMO-${1000 + k}`, from: null, sentAt: createdAt } : null, history: [{ ts: createdAt, status, by: 'guest' }], createdAt, demo: true
    };
  };
  for (const [i, e] of (await publishedEvents(db)).entries()) {
    let left = Math.floor(e.left * 0.8); // always leaves room to book during the demo
    const rows = [];
    some(5 + (i * 3) % 13, i + 3).forEach((u, k) => {
      const qty = Math.min(1 + (i + k) % 3, left);
      if (qty < 1) return;
      left -= qty;
      rows.push(booking(u, e, qty, e.free ? 'confirmed' : ['confirmed', 'confirmed', 'payment_sent', 'confirmed', 'awaiting_payment'][k % 5], k));
    });
    await db.bookings.addMany(rows);
  }
  return Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await db[t].count({ demo: true })])));
}

module.exports = { addDemo, removeDemo, isDemo, keepDemo };

if (require.main === module) {
  (async () => {
    const { Store, DEFAULT_URI, DEFAULT_DB } = require('../lib/db');
    const { prepare } = require('./seed');
    const store = await Store.connect({ uri: process.env.MONGODB_URI || DEFAULT_URI, dbName: process.env.MONGODB_DB || DEFAULT_DB });
    try {
      await prepare(store, { importFile: require('path').join(__dirname, '..', 'data', 'db.json') });
      if (process.argv.includes('--remove')) console.log(`Removed ${await removeDemo(store.db)} demo records from "${store.name}".`);
      else console.log(`Added demo activity to "${store.name}":`, await addDemo(store.db), '\nTake it out again with: npm run demo:remove');
    } finally { await store.close(); }
  })().catch((err) => { console.error(err.message); process.exit(1); });
}
