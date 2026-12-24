'use strict';
// End-to-end API tests. Run with: npm test
// Needs MongoDB running locally (or MONGODB_URI). Starts a server on a random port with its own
// throwaway database, which is dropped at the end. The real "fomo" database is never touched.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { createApp } = require('../server/app');
const { Store, DEFAULT_URI } = require('../server/lib/db');
const { prepare } = require('../server/seed/seed');
const { ymd } = require('../server/lib/time');

let server, base, app, tmp;
const outbox = []; // what would have been texted or emailed
let mailDown = false;
const mongoUri = process.env.MONGODB_URI || DEFAULT_URI;
const dbName = `fomo_test_${process.pid}_${Date.now().toString(36)}`;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fomo-test-'));
  process.env.NODE_ENV = 'test';
  const notify = { siteUrl: 'http://fomo.test', sms: async (to, message) => outbox.push({ to, message }), email: async (to, message, subject) => { if (mailDown) throw new Error('mail server is down'); outbox.push({ to, message, subject }); } };
  app = await createApp({ mongoUri, dbName, notify, uploadsDir: path.join(tmp, 'uploads') });
  server = http.createServer((req, res) => app.handle(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  if (app) { await app.store.drop(); await app.close(); }
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Tiny client with a cookie jar, like a browser tab. */
function client() {
  let cookie = '';
  return async function call(method, url, body) {
    const headers = { Accept: 'application/json' };
    if (method !== 'GET') headers['X-Fomo-Client'] = 'web';
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(base + url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  };
}

async function signUp(call, email) {
  const s = await call('POST', '/api/auth/signup', { name: 'Test User', contact: email, password: 'secret123', city: 'islamabad', interests: ['sports'], age16: true, terms: true });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  assert.match(s.data.devCode, /^\d{6}$/);
  const v = await call('POST', '/api/auth/verify', { challengeId: s.data.challengeId, code: s.data.devCode });
  assert.equal(v.status, 201);
  return v.data.me;
}

function nextFreeSlot(av, venueId) {
  const v = av.venues[venueId];
  for (let ci = 0; ci < v.courts.length; ci++) {
    const i = v.courts[ci].indexOf('open');
    if (i >= 0) return { court: ci, hour: v.open + i };
  }
  return null;
}

test('bootstrap returns sample data and no signed-in user', async () => {
  const call = client();
  const r = await call('GET', '/api/bootstrap');
  assert.equal(r.status, 200);
  assert.ok(r.data.events.length >= 10);
  assert.ok(r.data.events.every((e) => e.ts > Date.now() - 864e5));
  assert.equal(r.data.me, null);
});

test('mutations without the client header are rejected (CSRF guard)', async () => {
  const res = await fetch(base + '/api/newsletter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'a@b.co' }) });
  assert.equal(res.status, 403);
});

test('sign-up validates input and needs the code', async () => {
  const call = client();
  const bad = await call('POST', '/api/auth/signup', { name: 'A', contact: 'nope', password: 'short', interests: [] });
  assert.equal(bad.status, 422);
  for (const k of ['name', 'contact', 'password', 'interests', 'age16', 'terms']) assert.ok(bad.data.error.fields[k], `expected error for ${k}`);
  const s = await call('POST', '/api/auth/signup', { name: 'Code Test', contact: 'code@test.pk', password: 'secret123', city: 'rawalpindi', interests: ['music'], age16: true, terms: true });
  const wrong = await call('POST', '/api/auth/verify', { challengeId: s.data.challengeId, code: s.data.devCode === '000000' ? '111111' : '000000' });
  assert.equal(wrong.status, 422);
  const ok = await call('POST', '/api/auth/verify', { challengeId: s.data.challengeId, code: s.data.devCode });
  assert.equal(ok.status, 201);
  const me = await call('GET', '/api/auth/me');
  assert.equal(me.data.me.email, 'code@test.pk');
});

test('login works for the seeded demo account and rejects a wrong password', async () => {
  const call = client();
  assert.equal((await call('POST', '/api/auth/login', { contact: 'demo@fomo.pk', password: 'wrong-pass1' })).status, 401);
  const r = await call('POST', '/api/auth/login', { contact: 'demo@fomo.pk', password: 'demo12345' });
  assert.equal(r.status, 200);
  assert.equal(r.data.me.role, 'member');
});

test('events and venues carry map coordinates, and payout accounts are never public', async () => {
  const boot = (await client()('GET', '/api/bootstrap')).data;
  assert.ok(boot.events.every((e) => Number.isFinite(e.lat) && Number.isFinite(e.lng)));
  assert.ok(boot.venues.every((v) => Number.isFinite(v.lat) && Number.isFinite(v.lng)));
  assert.ok(boot.areas.islamabad.includes('F-7'));
  const raw = JSON.stringify(boot);
  assert.ok(!/accountNumber|PK36 SAMP|0300 1000001/.test(raw), 'account details must not leak to everyone');
  assert.ok(boot.events.find((e) => !e.free).payWith, 'the payment method name is shown');
});

test('reserving a paid event: no platform fee, pay the host, host confirms', async () => {
  const guest = client(); const staff = client();
  await signUp(guest, 'tickets@test.pk');
  const boot = (await guest('GET', '/api/bootstrap')).data;
  const e = boot.events.find((x) => !x.free && x.left >= 2 && !x.age);
  const order = { idempotencyKey: 'test-key-123', type: 'event', eventId: e.id, tierId: e.tiers[0].id, qty: 2, name: 'Test User', phone: '03123456789', email: 'tickets@test.pk' };
  const first = await guest('POST', '/api/orders', order);
  assert.equal(first.status, 201, JSON.stringify(first.data));
  const b = first.data.booking;
  assert.equal(b.total, e.tiers[0].price * 2, 'no service fee');
  assert.equal(b.status, 'awaiting_payment');
  assert.ok(b.payTo && b.payTo.method, 'the guest sees how to pay the host');
  assert.ok(b.payBy > Date.now());
  const again = await guest('POST', '/api/orders', order);
  assert.equal(again.data.booking.ref, b.ref);
  assert.equal(again.data.idempotent, true);
  assert.equal((await guest('GET', '/api/events/' + e.id)).data.event.taken, e.taken + 2, 'the spot is held while unpaid');

  assert.equal((await guest('POST', `/api/bookings/${b.ref}/paid`, { txnId: '' })).status, 422);
  const paid = await guest('POST', `/api/bookings/${b.ref}/paid`, { txnId: 'TXN 88412' });
  assert.equal(paid.status, 200);
  assert.equal(paid.data.booking.status, 'payment_sent');

  // A guest cannot confirm their own payment.
  assert.equal((await guest('POST', `/api/host/bookings/${b.ref}/decision`, { action: 'confirm' })).status, 404);
  // Sample listings have no owner account, so the one admin acts for them.
  await staff('POST', '/api/auth/login', { contact: 'admin@fomo.pk', password: 'admin12345' });
  const list = (await staff('GET', '/api/host/bookings')).data.bookings;
  const row = list.find((x) => x.ref === b.ref);
  assert.equal(row.payment.txnId, 'TXN 88412');
  assert.equal((await staff('POST', `/api/host/bookings/${b.ref}/decision`, { action: 'not_received' })).status, 200);
  assert.equal((await guest('GET', `/api/bookings/${b.ref}`)).data.booking.status, 'awaiting_payment');
  await guest('POST', `/api/bookings/${b.ref}/paid`, { txnId: 'TXN 88413' });
  assert.equal((await staff('POST', `/api/host/bookings/${b.ref}/decision`, { action: 'confirm' })).status, 200);
  assert.equal((await guest('GET', `/api/bookings/${b.ref}`)).data.booking.status, 'confirmed');
});

test('free RSVPs are confirmed straight away', async () => {
  const call = client();
  await signUp(call, 'free@test.pk');
  const e = (await call('GET', '/api/bootstrap')).data.events.find((x) => x.free && x.left > 0);
  const r = await call('POST', '/api/orders', { idempotencyKey: 'free-key-123', type: 'event', eventId: e.id, tierId: e.tiers[0].id, qty: 1, name: 'Test User', phone: '03123456789', email: 'free@test.pk' });
  assert.equal(r.status, 201);
  assert.equal(r.data.booking.status, 'confirmed');
  assert.equal(r.data.booking.payTo, undefined);
});

test('age-restricted events need confirmation', async () => {
  const call = client();
  await signUp(call, 'age@test.pk');
  const boot = (await call('GET', '/api/bootstrap')).data;
  const e = boot.events.find((x) => x.age === 18 && x.left > 0);
  const r = await call('POST', '/api/orders', { idempotencyKey: 'age-key-123', type: 'event', eventId: e.id, tierId: e.tiers[0].id, qty: 1, name: 'Test User', phone: '03123456789', email: 'age@test.pk' });
  assert.equal(r.status, 422);
  assert.ok(r.data.error.fields.ageConfirmed);
});

test('a court slot cannot be double-booked', async () => {
  const alice = client(); const bob = client();
  await signUp(alice, 'alice@test.pk');
  await signUp(bob, 'bob@test.pk');
  const tomorrow = new Date(Date.now() + 5 * 3600e3 + 864e5).toISOString().slice(0, 10);
  const av = (await alice('GET', '/api/availability?date=' + tomorrow)).data;
  const slot = nextFreeSlot(av, 'court-nine');
  assert.ok(slot, 'expected a free slot tomorrow');
  const h1 = await alice('POST', '/api/holds', { venueId: 'court-nine', date: tomorrow, ...slot });
  assert.equal(h1.status, 201);
  const h2 = await bob('POST', '/api/holds', { venueId: 'court-nine', date: tomorrow, ...slot });
  assert.equal(h2.status, 409, 'Bob must not be able to hold a slot Alice is holding');
  const reserved = await alice('POST', '/api/orders', { idempotencyKey: 'court-key-1', type: 'venue', holdId: h1.data.hold.id, name: 'Alice', phone: '03123456789', email: 'alice@test.pk' });
  assert.equal(reserved.status, 201, JSON.stringify(reserved.data));
  assert.equal(reserved.data.booking.status, 'awaiting_payment');
  const avAfter = (await bob('GET', '/api/availability?date=' + tomorrow)).data;
  assert.equal(avAfter.venues['court-nine'].courts[slot.court][slot.hour - avAfter.venues['court-nine'].open], 'booked');
  const h3 = await bob('POST', '/api/holds', { venueId: 'court-nine', date: tomorrow, ...slot });
  assert.equal(h3.status, 409);
});

test('cancelling: nothing owed before paying, the host rule after', async () => {
  const call = client(); const staff = client();
  await signUp(call, 'cancel@test.pk');
  await staff('POST', '/api/auth/login', { contact: 'admin@fomo.pk', password: 'admin12345' });
  const day = new Date(Date.now() + 5 * 3600e3 + 2 * 864e5).toISOString().slice(0, 10);
  const book = async (key) => {
    const av = (await call('GET', '/api/availability?date=' + day)).data;
    const slot = nextFreeSlot(av, 'shuttle-house');
    const hold = (await call('POST', '/api/holds', { venueId: 'shuttle-house', date: day, ...slot })).data.hold;
    return (await call('POST', '/api/orders', { idempotencyKey: key, type: 'venue', holdId: hold.id, name: 'Test User', phone: '03123456789', email: 'cancel@test.pk' })).data.booking;
  };
  const unpaid = await book('cancel-key-1');
  const c1 = await call('POST', `/api/bookings/${unpaid.ref}/cancel`);
  assert.equal(c1.data.booking.status, 'cancelled');
  assert.equal(c1.data.booking.refundAmount, 0);
  const paid = await book('cancel-key-2');
  await call('POST', `/api/bookings/${paid.ref}/paid`, { txnId: 'IBFT-2231' });
  await staff('POST', `/api/host/bookings/${paid.ref}/decision`, { action: 'confirm' });
  const c2 = await call('POST', `/api/bookings/${paid.ref}/cancel`);
  assert.equal(c2.data.booking.refundAmount, paid.total);
  assert.match(c2.data.booking.refundNote, /host/);
});

test('crew chat is members-only on the server', async () => {
  const call = client();
  await signUp(call, 'crew@test.pk');
  assert.equal((await call('GET', '/api/crews/weekend-hikers/messages')).status, 403);
  assert.equal((await call('POST', '/api/crews/weekend-hikers/join')).status, 200);
  const sent = await call('POST', '/api/crews/weekend-hikers/messages', { text: 'Call me on 0312 3456789' });
  assert.equal(sent.status, 201);
  assert.equal(sent.data.message.text, 'Call me on [number hidden]');
  assert.ok((await call('GET', '/api/crews/weekend-hikers/messages')).data.messages.some((m) => m.me && m.text === 'Call me on [number hidden]'));
});

test('any member can list an event; it goes live after the admin approves, and the host confirms payments', async () => {
  const host = client(); const staff = client(); const guest = client();
  await signUp(host, 'host@test.pk');
  await signUp(guest, 'guest@test.pk');
  const date = new Date(Date.now() + 5 * 3600e3 + 3 * 864e5).toISOString().slice(0, 10);
  const listing = { title: 'Sketch Club Sunset', cat: 'art', city: 'islamabad', area: 'F-10', place: 'Studio Rang, F-10', date, time: '18:00', hours: 2, price: 1500, cap: 20, age: 0, refund: 'full24', desc: 'Bring a sketchbook. We draw the Margallas as the sun goes down and share tips.', policy: true, lat: 33.6951, lng: 73.0129 };
  const noPayout = await host('POST', '/api/host/events', listing);
  assert.equal(noPayout.status, 422);
  assert.ok(noPayout.data.error.fields.payoutMethod, 'paid events need payment details');
  const payout = { method: 'JazzCash', accountTitle: 'Test Host', accountNumber: '0312 3456789', note: 'Use your booking ref' };
  const created = await host('POST', '/api/host/events', { ...listing, payout });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const id = created.data.event.id;
  assert.equal(created.data.event.lat, 33.6951);
  assert.equal((await host('GET', '/api/bootstrap')).data.me.payout.accountNumber, '0312 3456789', 'remembered for next time');
  assert.ok(!(await host('GET', '/api/bootstrap')).data.events.some((e) => e.id === id), 'pending listing must not be public');
  assert.equal((await host('POST', '/api/admin/decisions', { kind: 'event', id, decision: 'approved' })).status, 403, 'members cannot approve');
  await staff('POST', '/api/auth/login', { contact: 'admin@fomo.pk', password: 'admin12345' });
  assert.equal((await staff('POST', '/api/admin/decisions', { kind: 'event', id, decision: 'approved' })).status, 200);
  assert.ok((await guest('GET', '/api/bootstrap')).data.events.some((e) => e.id === id));

  const own = await host('POST', '/api/orders', { idempotencyKey: 'own-key-123', type: 'event', eventId: id, tierId: 'general', qty: 1, name: 'Test Host', phone: '03123456789', email: 'host@test.pk' });
  assert.equal(own.status, 409, 'hosts do not book their own event');
  const r = await guest('POST', '/api/orders', { idempotencyKey: 'guest-key-123', type: 'event', eventId: id, tierId: 'general', qty: 1, name: 'Guest', phone: '03123456789', email: 'guest@test.pk' });
  assert.equal(r.status, 201);
  assert.equal(r.data.booking.payTo.accountNumber, '0312 3456789');
  await guest('POST', `/api/bookings/${r.data.booking.ref}/paid`, { txnId: 'JC-55120' });
  assert.equal((await host('GET', '/api/host/overview')).data.toConfirm, 1);
  assert.equal((await staff('POST', `/api/host/bookings/${r.data.booking.ref}/decision`, { action: 'confirm' })).status, 404, 'the admin does not confirm payments for member listings');
  assert.equal((await host('POST', `/api/host/bookings/${r.data.booking.ref}/decision`, { action: 'confirm' })).status, 200);
  assert.equal((await host('GET', '/api/host/overview')).data.received, 1500);

  const music = await host('POST', '/api/host/events', { ...listing, payout, title: 'Late Night Set', cat: 'music' });
  assert.equal(music.status, 422);
  assert.ok(music.data.error.fields.permit, 'music events need a permit');
});

test('static files and client-side routes are served with security headers', async () => {
  const r = await fetch(base + '/events/sunday-padel-social');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(await r.text(), /<div id="layer">/);
  const traversal = await fetch(base + '/%2e%2e/server/index.js');
  assert.notEqual(traversal.status, 200);
});

const person = (email) => ({ name: 'Test User', phone: '03123456789', email });
const day = (n) => new Date(Date.now() + 5 * 3600e3 + n * 864e5).toISOString().slice(0, 10);

test('many people booking the last spots at once never oversell the event', async () => {
  const people = await Promise.all(Array.from({ length: 12 }, async (_, i) => { const c = client(); await signUp(c, `race${i}@test.pk`); return c; }));
  await app.store.db.events.add({ ...(await app.store.db.events.get({ id: 'margalla-morning-hike' })), id: 'tiny-event', cap: 5 });
  const res = await Promise.all(people.map((c, i) => c('POST', '/api/orders', { idempotencyKey: 'race-key-' + i, type: 'event', eventId: 'tiny-event', tierId: 'rsvp', qty: 1, ...person(`race${i}@test.pk`) })));
  assert.equal(res.filter((r) => r.status === 201).length, 5);
  assert.equal(res.filter((r) => r.status === 409).length, 7);
  assert.equal((await people[0]('GET', '/api/events/tiny-event')).data.event.left, 0);

  // The same slot, tapped by everyone at the same moment.
  const holds = await Promise.all(people.map((c) => c('POST', '/api/holds', { venueId: 'court-nine', court: 2, date: day(4), hour: 18 })));
  assert.equal(holds.filter((r) => r.status === 201).length, 1);
  // A double-tap on "Reserve" makes one booking.
  const i = holds.findIndex((r) => r.status === 201);
  const order = { idempotencyKey: 'double-tap-1', type: 'venue', holdId: holds[i].data.hold.id, ...person('x@test.pk') };
  const taps = await Promise.all([1, 2, 3].map(() => people[i]('POST', '/api/orders', order)));
  assert.equal(new Set(taps.map((r) => r.data.booking.ref)).size, 1);
});

test('MongoDB itself refuses a second active booking for the same slot', async () => {
  const { bookings } = app.store.db;
  const b = { slotKey: 'x|0|2030-01-01|9', status: 'confirmed', userId: null, type: 'venue', itemId: 'x' };
  await bookings.add({ ...b, ref: 'T-1' });
  await assert.rejects(bookings.add({ ...b, ref: 'T-2' }), /one_active_booking_per_slot/);
  await bookings.change({ ref: 'T-1' }, { $set: { status: 'cancelled' } });
  await bookings.add({ ...b, ref: 'T-3' });
  await bookings.remove({ itemId: 'x' });
});

test('query operators sent as input are treated as bad input, not run', async () => {
  const call = client();
  assert.equal((await call('POST', '/api/auth/login', { contact: { $ne: null }, password: { $ne: null } })).status, 401);
  assert.equal((await call('POST', '/api/auth/verify', { challengeId: { $ne: null }, code: '123456' })).status, 410);
  await signUp(call, 'inject@test.pk');
  assert.equal((await call('POST', '/api/orders', { idempotencyKey: 'inject-key-1', type: 'event', eventId: { $ne: null }, tierId: 'rsvp', qty: 1, ...person('inject@test.pk') })).status, 404);
  assert.equal((await call('POST', '/api/holds', { venueId: { $ne: null }, court: 0, date: day(1), hour: 12 })).status, 422);
});

test('counts and ratings come from real records', async () => {
  const call = client();
  const me = await signUp(call, 'review@test.pk');
  const crew = async () => (await call('GET', '/api/bootstrap')).data.crews.find((c) => c.id === 'slow-readers');
  const n = (await crew()).members;
  await call('POST', '/api/crews/slow-readers/join');
  await call('POST', '/api/crews/slow-readers/join');
  assert.equal((await crew()).members, n + 1);

  const e = (await call('GET', '/api/bootstrap')).data.events.find((x) => x.id === 'startup-builders-meetup');
  const b = (await call('POST', '/api/orders', { idempotencyKey: 'review-key-1', type: 'event', eventId: e.id, tierId: e.tiers[0].id, qty: 1, ...person('review@test.pk') })).data.booking;
  const review = { rating: 4, text: 'Good crowd and it started on time.' };
  assert.equal((await call('POST', `/api/bookings/${b.ref}/review`, review)).status, 409, 'not before the plan happens');
  await app.store.db.bookings.change({ ref: b.ref }, { $set: { whenTs: Date.now() - 3600e3 } });
  assert.equal((await call('POST', `/api/bookings/${b.ref}/review`, review)).status, 201);
  assert.equal((await call('POST', `/api/bookings/${b.ref}/review`, review)).status, 409, 'one review per booking');
  const h = (await call('GET', '/api/bootstrap')).data.hosts[e.host];
  assert.deepEqual([h.rating, h.reviews], [4, 1]);
  assert.ok(me.id);
});

test('unpaid reservations are released, and deleting an account clears its data', async () => {
  const call = client();
  const me = await signUp(call, 'gone@test.pk');
  const e = (await call('GET', '/api/bootstrap')).data.events.find((x) => !x.free && !x.age && x.left > 1);
  const b = (await call('POST', '/api/orders', { idempotencyKey: 'expire-key-1', type: 'event', eventId: e.id, tierId: e.tiers[0].id, qty: 1, ...person('gone@test.pk') })).data.booking;
  await app.store.db.bookings.change({ ref: b.ref }, { $set: { createdAt: Date.now() - 25 * 3600e3 } });
  await app.housekeeping();
  assert.equal((await call('GET', `/api/bookings/${b.ref}`)).data.booking.status, 'expired');
  assert.equal((await call('DELETE', '/api/me')).status, 200);
  assert.equal((await call('GET', '/api/auth/me')).data.me, null);
  assert.equal(await app.store.db.users.has({ id: me.id }), false);
  assert.equal((await app.store.db.bookings.get({ ref: b.ref })).contact, null);
});

test('an old JSON data file is imported once, keeping accounts, crews and bookings', async () => {
  const file = path.join(tmp, 'old.json');
  const user = { id: 'u_old', email: 'old@test.pk', name: 'Old Member', passwordHash: 'x', role: 'member', saved: [], prefs: {} };
  fs.writeFileSync(file, JSON.stringify({
    version: 2, createdAt: Date.now(), hosts: { h1: { name: 'Host', rating: 4.9, reviews: 112, hosted: 34 } }, events: [], users: [user],
    crews: [{ id: 'c1', name: 'Crew', members: 400, createdDays: 10, status: 'published', ownerId: null }], memberships: [{ crewId: 'c1', userId: 'u_old', role: 'member' }],
    venues: [], bookings: [{ ref: 'FOMO-OLD', userId: 'u_old', status: 'confirmed', slotKey: null }], orders: { 'u_old:key': 'FOMO-OLD' }
  }));
  const store = await Store.connect({ uri: mongoUri, dbName: dbName + '_import' });
  try {
    assert.equal(await prepare(store, { importFile: file }), 'imported');
    assert.equal(await prepare(store, { importFile: file }), 'existing');
    assert.equal(await store.db.users.count(), 1);
    assert.equal((await store.db.bookings.get({ ref: 'FOMO-OLD' })).orderKey, 'u_old:key');
    assert.equal((await store.db.hosts.get({ id: 'h1' })).rating, undefined);
    assert.equal(await store.db.memberships.count({ crewId: 'c1' }), 1);
  } finally { await store.drop(); await store.close(); }
});

/** A listing form that passes validation, for `days` from now at 19:00. */
const eventForm = (over = {}, days = 6) => ({
  title: 'Rooftop Chess Evening', cat: 'community', city: 'islamabad', area: 'F-7', place: 'Chai Rooftop', date: ymd(Date.now() + days * 864e5), time: '19:00', hours: 2,
  price: 0, cap: 10, age: 0, refund: 'free', desc: 'Friendly chess for every level. Boards are provided, just bring yourself.', policy: true, ...over
});
const crewForm = (name, visibility) => ({ name, desc: 'We meet every week and look after each other on the way there.', cat: 'outdoors', city: 'islamabad', visibility, rules: ['Be kind'], first: '', policy: true });
async function adminClient() {
  const staff = client();
  assert.equal((await staff('POST', '/api/auth/login', { contact: 'admin@fomo.pk', password: 'admin12345' })).status, 200);
  return staff;
}
const book = (call, e, key, qty = 1) => call('POST', '/api/orders', { idempotencyKey: key, type: 'event', eventId: e.id, tierId: 'general', qty, name: 'Test User', phone: '03123456789', email: 'x@test.pk' });

test('a crew where members approve: a stranger waits, and cannot read the chat until let in', async () => {
  const founder = client(); const stranger = client(); const other = client(); const staff = await adminClient();
  await signUp(founder, 'founder@test.pk'); await signUp(stranger, 'stranger@test.pk'); await signUp(other, 'other@test.pk');
  const crew = (await founder('POST', '/api/crews', crewForm('Quiet Hikers', 'Members approve'))).data.crew;
  await staff('POST', '/api/admin/decisions', { kind: 'crew', id: crew.id, decision: 'approved' });
  await founder('POST', `/api/crews/${crew.id}/messages`, { text: 'Founder only for now' });

  const ask = await stranger('POST', `/api/crews/${crew.id}/join`);
  assert.equal(ask.status, 200);
  assert.equal(ask.data.joined, false);
  assert.equal(ask.data.requested, true);
  assert.equal(ask.data.crew.members, 1, 'a request does not count as a member');
  await stranger('POST', `/api/crews/${crew.id}/join`); // asking twice is still one request
  assert.equal((await stranger('GET', `/api/crews/${crew.id}/messages`)).status, 403);
  assert.equal((await stranger('POST', `/api/crews/${crew.id}/messages`, { text: 'hello' })).status, 403);
  const me = (await stranger('GET', '/api/auth/me')).data.me;
  assert.deepEqual([me.joined.includes(crew.id), me.requested.includes(crew.id)], [false, true]);

  assert.equal((await stranger('GET', `/api/crews/${crew.id}/requests`)).status, 403, 'only the founder sees requests');
  const open = (await founder('GET', `/api/crews/${crew.id}/requests`)).data.requests;
  assert.equal(open.length, 1);
  assert.equal((await stranger('POST', `/api/crews/${crew.id}/requests/${open[0].id}`, { decision: 'approve' })).status, 403, 'nobody lets themselves in');
  assert.equal((await founder('POST', `/api/crews/${crew.id}/requests/${open[0].id}`, { decision: 'maybe' })).status, 422);
  const yes = await founder('POST', `/api/crews/${crew.id}/requests/${open[0].id}`, { decision: 'approve' });
  assert.equal(yes.data.crew.members, 2);
  assert.equal((await stranger('GET', `/api/crews/${crew.id}/messages`)).status, 200);
  assert.equal((await founder('POST', `/api/crews/${crew.id}/requests/${open[0].id}`, { decision: 'approve' })).status, 404, 'already answered');

  await other('POST', `/api/crews/${crew.id}/join`);
  const next = (await founder('GET', `/api/crews/${crew.id}/requests`)).data.requests[0];
  await founder('POST', `/api/crews/${crew.id}/requests/${next.id}`, { decision: 'decline' });
  assert.equal((await other('GET', `/api/crews/${crew.id}/messages`)).status, 403);
  assert.equal((await other('GET', '/api/auth/me')).data.me.requested.length, 0);
});

test('forgotten password: a one-time link changes it and signs out every device', async () => {
  const call = client(); const phone = client();
  await signUp(call, 'forgot@test.pk');
  await phone('POST', '/api/auth/login', { contact: 'forgot@test.pk', password: 'secret123' });
  const known = await call('POST', '/api/auth/forgot', { contact: 'forgot@test.pk' });
  const mail = outbox.at(-1);
  assert.equal(mail.to, 'forgot@test.pk');
  const token = mail.message.split('/reset#')[1].split('\n')[0];
  assert.match(token, /^[0-9a-f]{64}$/);
  const sent = outbox.length;
  const unknown = await call('POST', '/api/auth/forgot', { contact: 'nobody@test.pk' });
  assert.deepEqual(unknown.data, known.data, 'the answer never says who has an account');
  assert.equal(outbox.length, sent, 'and nothing is sent');
  assert.ok(!JSON.stringify(await app.store.db.resets.list()).includes(token), 'only a hash of the token is stored');

  assert.equal((await call('POST', '/api/auth/reset', { token, password: 'short' })).status, 422);
  assert.equal((await call('POST', '/api/auth/reset', { token: 'wrong', password: 'brandnew99' })).status, 410);
  const both = await Promise.all([1, 2].map(() => client()('POST', '/api/auth/reset', { token, password: 'brandnew99' })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 410], 'the link works once');
  assert.equal((await phone('GET', '/api/auth/me')).data.me, null, 'old sessions are gone');
  assert.equal((await phone('POST', '/api/auth/login', { contact: 'forgot@test.pk', password: 'secret123' })).status, 401);
  assert.equal((await phone('POST', '/api/auth/login', { contact: 'forgot@test.pk', password: 'brandnew99' })).status, 200);

  await call('POST', '/api/auth/forgot', { contact: 'forgot@test.pk' });
  const late = outbox.at(-1).message.split('/reset#')[1].split('\n')[0];
  await app.store.db.resets.changeAll({}, { $set: { expiresAt: Date.now() - 1 } });
  assert.equal((await call('POST', '/api/auth/reset', { token: late, password: 'brandnew77' })).status, 410, 'links expire');
});

test('hosts can edit their own event: it is reviewed again, and booked guests are protected', async () => {
  const hostCall = client(); const guest = client(); const staff = await adminClient();
  await signUp(hostCall, 'edit-host@test.pk'); await signUp(guest, 'edit-guest@test.pk');
  const e = (await hostCall('POST', '/api/host/events', eventForm())).data.event;
  const url = `/api/host/events/${e.id}`;
  await staff('POST', '/api/admin/decisions', { kind: 'event', id: e.id, decision: 'approved' });

  assert.equal((await guest('PUT', url, eventForm({ title: 'Hijacked' }))).status, 404, 'only the owner can edit');
  assert.equal((await hostCall('PUT', url, eventForm({ title: 'x', desc: 'short' }))).status, 422);
  const cap = await hostCall('PUT', url, eventForm({ cap: 12 }));
  assert.equal(cap.status, 200, JSON.stringify(cap.data));
  assert.deepEqual([cap.data.event.status, cap.data.event.cap, cap.data.needsReview], ['published', 12, false]);

  const b = await book(guest, e, 'edit-booking-1', 3);
  assert.equal(b.status, 201, JSON.stringify(b.data));
  assert.ok((await hostCall('PUT', url, eventForm({}, 8))).data.error.fields.date, 'the date is fixed once booked');
  assert.ok((await hostCall('PUT', url, eventForm({ cap: 2 }))).data.error.fields.cap, 'capacity stays above what is booked');
  const renamed = await hostCall('PUT', url, eventForm({ title: 'Rooftop Chess Night', place: 'Second Floor' }));
  assert.deepEqual([renamed.data.event.status, renamed.data.needsReview], ['pending', true]);
  assert.equal((await guest('GET', `/api/events/${e.id}`)).status, 404, 'hidden until the admin checks it again');
  const kept = (await guest('GET', `/api/bookings/${b.data.booking.ref}`)).data.booking;
  assert.deepEqual([kept.status, kept.title], ['confirmed', 'Rooftop Chess Night']);
});

test('hosts can remove their own event: guests are told, and it cannot be booked again', async () => {
  const hostCall = client(); const guest = client(); const staff = await adminClient();
  await signUp(hostCall, 'remove-host@test.pk'); await signUp(guest, 'remove-guest@test.pk');
  const e = (await hostCall('POST', '/api/host/events', eventForm({ title: 'Cancelled Picnic' }))).data.event;
  await staff('POST', '/api/admin/decisions', { kind: 'event', id: e.id, decision: 'approved' });
  const ref = (await book(guest, e, 'remove-booking-1')).data.booking.ref;
  assert.equal((await guest('DELETE', `/api/host/events/${e.id}`)).status, 404);
  const gone = await hostCall('DELETE', `/api/host/events/${e.id}`);
  assert.deepEqual([gone.status, gone.data.cancelled], [200, 1]);
  const b = (await guest('GET', `/api/bookings/${ref}`)).data.booking;
  assert.equal(b.status, 'cancelled');
  assert.match(b.refundNote, /host cancelled/);
  assert.equal((await book(guest, e, 'remove-booking-2')).status, 404);
  assert.equal((await hostCall('GET', '/api/host/events')).data.events.length, 0);
  assert.equal((await hostCall('DELETE', `/api/host/events/${e.id}`)).status, 404);
  assert.equal((await staff('POST', '/api/admin/decisions', { kind: 'event', id: e.id, decision: 'approved' })).status, 404, 'removed stays removed');
});

test('broken input gets a clear 400 or 422, never a server error', async () => {
  for (const p of ['/%E0%A4%A', '/%00', '/api/events/%E0%A4%A', '/js/%']) assert.equal((await fetch(base + p)).status, 400, p);
  const send = (url, method, body, cookie = '') => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Fomo-Client': 'web', Cookie: cookie }, body });
  for (const body of ['null', '[]', '5', '"text"', '{broken']) assert.equal((await send('/api/auth/login', 'POST', body)).status, 400, body);
  assert.equal((await fetch(base + '/api/auth/me', { headers: { Cookie: 'fomo_session=%E0%A4%A' } })).status, 200, 'a broken cookie just means signed out');

  // Every route that takes a body, with odd but valid JSON.
  const login = await send('/api/auth/login', 'POST', JSON.stringify({ contact: 'admin@fomo.pk', password: 'admin12345' }));
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const posts = ['/api/auth/signup', '/api/auth/verify', '/api/auth/login', '/api/auth/forgot', '/api/auth/reset', '/api/newsletter', '/api/crews', '/api/crews/weekend-hikers/messages', '/api/crews/weekend-hikers/requests/x', '/api/reports',
    '/api/venue-requests', '/api/holds', '/api/orders', '/api/bookings/x/paid', '/api/bookings/x/review', '/api/host/bookings/x/decision', '/api/host/events', '/api/admin/decisions'];
  const routes = posts.map((u) => ['POST', u]).concat([['PATCH', '/api/me/prefs'], ['PUT', '/api/me/payout'], ['PATCH', '/api/host/events/x/payout'], ['PUT', '/api/host/events/x']]);
  const keys = ['contact', 'email', 'password', 'name', 'code', 'token', 'challengeId', 'payout', 'permit', 'rules', 'interests', 'date', 'type', 'eventId', 'holdId', 'kind', 'id', 'text', 'idempotencyKey'];
  for (const [method, url] of routes) {
    for (const v of [null, {}, [], { $gt: '' }, 1e999, 'x'.repeat(3000)]) {
      const r = await send(url, method, JSON.stringify(Object.fromEntries(keys.map((k) => [k, v]))), cookie);
      assert.ok(r.status < 500, `${method} ${url} with ${JSON.stringify(v).slice(0, 20)} gave ${r.status}`);
    }
  }
});

test('privacy settings: initials show in a crew only while the profile is public', async () => {
  const call = client();
  await signUp(call, 'private@test.pk');
  const crew = (await call('POST', '/api/crews', crewForm('Privacy Walkers', 'Public'))).data.crew;
  assert.deepEqual(crew.faces, ['TU']);
  assert.equal((await call('PATCH', '/api/me/prefs', { publicProfile: false })).data.prefs.publicProfile, false);
  const after = (await call('POST', `/api/crews/${crew.id}/join`)).data.crew;
  assert.deepEqual([after.faces, after.members], [[], 1], 'still counted, no longer shown');
});

/** A member with one confirmed booking, moved to start in `hours` hours as if it was made a week ago. */
async function bookedMember(email, hours, set = {}, bookingEmail = email) {
  const call = client();
  await signUp(call, email);
  const r = await call('POST', '/api/orders', { idempotencyKey: `remind-${email}`, type: 'event', eventId: 'saidpur-photo-walk', tierId: 'rsvp', qty: 1, name: 'Test User', phone: '03123456789', email: bookingEmail });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const ref = r.data.booking.ref;
  await app.store.db.bookings.change({ ref }, { $set: { whenTs: Date.now() + hours * 3600e3, createdAt: Date.now() - 7 * 864e5, ...set } });
  return { call, ref, mails: () => outbox.filter((m) => m.to === email && /^Reminder/.test(m.subject || '')) };
}

test('reminders: one email in the last 24 hours, never two', async () => {
  const soon = await bookedMember('soon@test.pk', 23);
  const later = await bookedMember('later@test.pk', 25);
  await Promise.all([app.remind(), app.remind()]); // overlapping runs
  await app.remind();
  assert.equal(soon.mails().length, 1);
  assert.match(soon.mails()[0].message, new RegExp(soon.ref));
  assert.equal(later.mails().length, 0, 'too early');
  await app.remind(Date.now() + 2 * 3600e3);
  assert.equal(later.mails().length, 1);
  const seen = (await soon.call('GET', `/api/bookings/${soon.ref}`)).data.booking;
  assert.ok(!('remindedAt' in seen) && !('reminderTries' in seen), 'internal fields stay on the server');
});

test('reminders: not for people who opted out, cancelled, unpaid, just booked or past plans', async () => {
  const off = await bookedMember('off@test.pk', 20);
  await off.call('PATCH', '/api/me/prefs', { reminders: false });
  const cancelled = await bookedMember('cancelled@test.pk', 20);
  assert.equal((await cancelled.call('POST', `/api/bookings/${cancelled.ref}/cancel`)).status, 200);
  const unpaid = await bookedMember('unpaid@test.pk', 20, { status: 'awaiting_payment', createdAt: Date.now() - 3600e3 });
  const fresh = await bookedMember('fresh@test.pk', 20, { createdAt: Date.now() });
  const past = await bookedMember('past@test.pk', -1);
  await app.remind();
  for (const m of [off, cancelled, unpaid, fresh, past]) assert.equal(m.mails().length, 0);
});

test('reminders: a failed email is tried again later', async () => {
  const m = await bookedMember('retry@test.pk', 20);
  mailDown = true;
  try { await app.remind(); } finally { mailDown = false; }
  await app.remind();
  assert.equal(m.mails().length, 0, 'waits before trying again');
  await app.remind(Date.now() + 11 * 60e3);
  assert.equal(m.mails().length, 1);
});

test('emails are handed to the SMTP server with the right address, subject and text', async () => {
  const { createNotify } = require('../server/lib/notify');
  let got = '';
  const smtp = require('net').createServer((s) => {
    let data = false;
    s.on('error', () => {});
    s.write('220 test\r\n');
    s.on('data', (d) => {
      got += d;
      if (data) { if (got.endsWith('\r\n.\r\n')) { data = false; s.write('250 ok\r\n'); } return; }
      const cmd = String(d).slice(0, 4).toUpperCase();
      if (cmd === 'DATA') { data = true; s.write('354 go\r\n'); } else if (cmd === 'QUIT') s.end('221 bye\r\n'); else s.write('250 ok\r\n');
    });
  });
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  try {
    const notify = createNotify({ siteUrl: 'http://fomo.test', env: { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), MAIL_FROM: 'fomo <hello@fomo.test>' } });
    assert.equal(notify.emailConnected, true);
    await notify.email('demo@fomo.pk', 'sample account', 'Never sent');
    assert.equal(got, '', 'sample accounts never get real email');
    await notify.email('guest@test.pk', 'See you there', 'Reminder: hike');
  } finally { smtp.close(); }
  assert.match(got, /RCPT TO:<guest@test\.pk>/);
  assert.match(got, /Subject: Reminder: hike/);
  assert.match(got, /See you there/);
  assert.equal(createNotify({ siteUrl: '', env: {} }).emailConnected, false, 'without settings nothing is sent');
});

const signupBody = (contact) => ({ name: 'Test User', contact, password: 'secret123', city: 'islamabad', interests: ['sports'], age16: true, terms: true });

test('the 6-digit code goes to whichever one was used: the email or the mobile number', async () => {
  const from = outbox.length;
  const byMail = (await client()('POST', '/api/auth/signup', signupBody('Codes@Test.pk'))).data;
  const byPhone = (await client()('POST', '/api/auth/signup', signupBody('+92 321 5550001'))).data;
  const [mail, sms] = outbox.slice(from);
  assert.equal(outbox.length, from + 2, 'one message each');
  assert.deepEqual([mail.to, byMail.channel], ['codes@test.pk', 'email']);
  assert.deepEqual([sms.to, byPhone.channel, byPhone.sentTo], ['03215550001', 'phone', '0321 ••• 001']);
  assert.ok(mail.message.includes(byMail.devCode) && mail.subject.includes(byMail.devCode));
  assert.ok(sms.message.includes(byPhone.devCode));
});

test('people can sign up, log in and reset with only a mobile number', async () => {
  const call = client();
  const me = await signUp(call, '0321 5550002');
  assert.deepEqual([me.phone, me.email, me.phoneVerified, me.emailVerified], ['03215550002', null, true, false]);
  await signUp(client(), '03215550003'); // a second account without an email is fine
  assert.equal((await client()('POST', '/api/auth/login', { contact: '+923215550002', password: 'secret123' })).status, 200, 'same number, written differently');
  const again = await client()('POST', '/api/auth/signup', signupBody('+923215550002'));
  assert.match(again.data.error.fields.contact, /number already exists/);
  await client()('POST', '/api/auth/forgot', { contact: '03215550002' });
  assert.equal(outbox.at(-1).to, '03215550002');
  assert.match(outbox.at(-1).message, /\/reset#[0-9a-f]{64}/);
  // Two people verifying the same number at once: one account.
  const pair = [];
  for (let i = 0; i < 2; i++) { const s = (await client()('POST', '/api/auth/signup', signupBody('03215550004'))).data; pair.push(s); if (!i) await app.store.db.challenges.change({ id: s.challengeId }, { $set: { contact: 'kept' } }); }
  const done = await Promise.all(pair.map((s) => client()('POST', '/api/auth/verify', { challengeId: s.challengeId, code: s.devCode })));
  assert.deepEqual(done.map((r) => r.status).sort(), [201, 409]);
});

test('a code that was really sent is not shown on the page, and a failed send says so', async () => {
  app.notify.emailConnected = true;
  try {
    const s = await client()('POST', '/api/auth/signup', signupBody('private-code@test.pk'));
    assert.deepEqual([s.status, s.data.delivered, s.data.devCode], [200, true, undefined]);
    mailDown = true;
    const failed = await client()('POST', '/api/auth/signup', signupBody('no-mail@test.pk'));
    assert.deepEqual([failed.status, failed.data.error.code], [502, 'send_failed']);
  } finally { mailDown = false; app.notify.emailConnected = false; }
});

test('texts are handed to Twilio in international format, and reminders reach people without an email', async () => {
  const { createNotify } = require('../server/lib/notify');
  const seen = [];
  const fake = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }).on('end', () => { seen.push({ url: req.url, auth: req.headers.authorization, form: Object.fromEntries(new URLSearchParams(b)) }); res.writeHead(seen.length > 1 ? 400 : 201, { 'Content-Type': 'application/json' }); res.end('{"message":"not a real number"}'); }); });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  try {
    const notify = createNotify({ siteUrl: '', env: { TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'secret', TWILIO_FROM: '+15550001', TWILIO_API_URL: `http://127.0.0.1:${fake.address().port}` } });
    await notify.sms('03111111111', 'sample account'); // only printed
    await notify.sms('03215550009', 'hello');
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, '/2010-04-01/Accounts/AC1/Messages.json');
    assert.equal(seen[0].auth, 'Basic ' + Buffer.from('AC1:secret').toString('base64'));
    assert.deepEqual(seen[0].form, { To: '+923215550009', From: '+15550001', Body: 'hello' });
    await assert.rejects(notify.sms('03215550009', 'again'), /400: not a real number/);
  } finally { fake.close(); }
  const { ref } = await bookedMember('03215550010', 20, {}, 'someone@test.pk');
  await app.remind();
  assert.ok(outbox.some((m) => m.to === '03215550010' && m.message.includes(ref)));
});

test('a database with the old email index is upgraded when the server starts', async () => {
  const name = `${dbName}_old`;
  const old = await Store.connect({ uri: mongoUri, dbName: name });
  try {
    await old.mongo.collection('users').createIndex({ email: 1 }, { unique: true });
    await old.db.users.add({ id: 'a', email: 'a@test.pk', phone: '03000000001' });
    await old.db.users.add({ id: 'b', email: 'b@test.pk', phone: '03000000001' }); // shared numbers were allowed before
    await old.ensureIndexes();
    await old.ensureIndexes();
    await old.db.users.add({ id: 'c', phone: '03000000002', phoneLogin: true });
    await old.db.users.add({ id: 'd', phone: '03000000003', phoneLogin: true });
    await assert.rejects(old.db.users.add({ id: 'e', email: 'a@test.pk' }), { code: 11000 });
  } finally { await old.drop(); await old.close(); }
});

test('a position gets a place name: rounded, asked once, and never an error', async () => {
  const { createPlaceNames } = require('../server/lib/place-name');
  const asked = []; let broken = false;
  const fake = http.createServer((req, res) => { asked.push(new URL(req.url, 'http://x').searchParams); res.writeHead(broken ? 503 : 200, { 'Content-Type': 'application/json' }); res.end('{"address":{"suburb":"F-7","city":"Islamabad"}}'); });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  try {
    const placeName = createPlaceNames({ url: `http://127.0.0.1:${fake.address().port}`, gapMs: 1 });
    assert.deepEqual(await Promise.all([placeName(33.72149, 73.05712), placeName(33.72151, 73.05698)]), ['F-7', 'F-7']);
    assert.deepEqual([asked[0].get('lat'), asked[0].get('lon')], ['33.721', '73.057']);
    await placeName(33.721, 73.057);
    assert.ok(asked.length <= 2);
    broken = true;
    assert.equal(await placeName(33.6, 73.1), null);
  } finally { fake.close(); }
  for (const body of [{}, { lat: '33', lng: 73 }, { lat: 91, lng: 0 }, { lat: null, lng: null }]) assert.equal((await client()('POST', '/api/location/name', body)).status, 422);
});

test('emails can go through Brevo over HTTPS', async () => {
  const { createNotify } = require('../server/lib/notify');
  let got, status = 201;
  const fake = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }).on('end', () => { got = { url: req.url, key: req.headers['api-key'], body: JSON.parse(b) }; res.writeHead(status, { 'Content-Type': 'application/json' }); res.end('{"message":"sender not valid"}'); }); });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  try {
    const notify = createNotify({ siteUrl: '', env: { BREVO_API_KEY: 'k', MAIL_FROM: 'fomo <team@test.pk>', BREVO_API_URL: `http://127.0.0.1:${fake.address().port}` } });
    assert.equal(notify.emailConnected, true);
    await notify.email('demo@fomo.pk', 'sample'); assert.equal(got, undefined);
    await notify.email('a@test.pk', 'Hello', 'Hi');
    assert.deepEqual(got, { url: '/v3/smtp/email', key: 'k', body: { sender: { name: 'fomo', email: 'team@test.pk' }, to: [{ email: 'a@test.pk' }], subject: 'Hi', textContent: 'Hello' } });
    status = 400;
    await assert.rejects(notify.email('a@test.pk', 'Hello'), /400: sender not valid/);
  } finally { fake.close(); }
});

test('a public demo keeps its shared member and sample activity, without the known admin password', async () => {
  const { keepDemo } = require('../server/seed/demo');
  const old = { NODE_ENV: process.env.NODE_ENV, ADMIN_PASSWORD: process.env.ADMIN_PASSWORD, FOMO_DEMO: process.env.FOMO_DEMO };
  Object.assign(process.env, { NODE_ENV: 'production', ADMIN_PASSWORD: 'a-new-password-1', FOMO_DEMO: 'true' });
  let site, web;
  try {
    site = await createApp({ mongoUri, dbName: `${dbName}_demo`, notify: app.notify });
    web = http.createServer((req, res) => site.handle(req, res));
    await new Promise((r) => web.listen(0, '127.0.0.1', r));
    const login = (contact, password) => fetch(`http://127.0.0.1:${web.address().port}/api/auth/login`, { method: 'POST', headers: { 'X-Fomo-Client': 'web', 'Content-Type': 'application/json' }, body: JSON.stringify({ contact, password }) }).then((r) => r.status);
    assert.deepEqual([await login('demo@fomo.pk', 'demo12345'), await login('admin@fomo.pk', 'admin12345')], [200, 401]);
    const { db } = site.store, n = await db.bookings.count({ demo: true });
    assert.ok(n > 0);
    const one = (await db.bookings.list({ demo: true }, { limit: 1 }))[0].ref;
    await keepDemo(db); assert.ok(await db.bookings.has({ ref: one }), 'nothing changes while plans are still coming up');
    await db.users.remove({ email: 'demo@fomo.pk' });
    await keepDemo(db); assert.ok(await db.users.has({ email: 'demo@fomo.pk' }));
  } finally {
    for (const [k, v] of Object.entries(old)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    if (web) web.close();
    if (site) { await site.store.drop(); await site.close(); }
  }
});
