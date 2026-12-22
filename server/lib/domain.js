'use strict';
// Domain rules shared by routes: event views, venue availability, fees and refunds.
const { DAY, pk, dayStartPk, ymd, parseYmd, eventTimes } = require('./time');
const { areaPoints, coordsFor } = require('./geo');
const { ACTIVE } = require('./db');

/* ---------- Bookings and payments ----------
 * FOMO does not take money. A paid booking reserves the spot, the guest pays the host directly
 * (JazzCash, Easypaisa, bank transfer…) and the host confirms they received it.
 *   awaiting_payment → payment_sent → confirmed
 *                   ↘ cancelled / expired      ↘ declined (host did not receive it)
 */
const isActive = (b) => ACTIVE.includes(b.status);
const PAY_WINDOW_MS = 24 * 3600e3;

/** When an unpaid reservation is released: 24 hours after booking, or the start time if sooner. */
function payDeadline(b) { return Math.min(b.createdAt + PAY_WINDOW_MS, b.whenTs); }

const PAYOUT_METHODS = ['JazzCash', 'Easypaisa', 'Bank transfer', 'Raast', 'Cash on arrival'];
/** What anyone browsing may see about how a host takes payment: the method only, never the account. */
function payoutPublic(p) { return p && p.method ? p.method : null; }

/** What the host's rule says about a refund if the booking is cancelled at `now`. The host pays it back directly. */
function refundFor(b, now = Date.now()) {
  const hrs = (b.whenTs - now) / 3600e3;
  if (!b.total) return { amount: 0, text: 'Free RSVP. Your spot goes to the next person.' };
  if (b.status === 'awaiting_payment') return { amount: 0, text: 'You haven’t paid yet, so there is nothing to refund' };
  const full = { amount: b.total, text: `Full refund of PKR ${b.total.toLocaleString('en-US')} from the host` };
  if (b.refund === 'venue') return hrs >= 6 ? full : { amount: 0, text: 'Less than 6 hours to go, so no refund under the venue rule' };
  if (b.refund === 'full24') return hrs >= 24 ? full : { amount: 0, text: 'Less than 24 hours to go, so no refund' };
  if (hrs >= 48) return full;
  if (hrs >= 24) { const half = Math.round(b.subtotal / 2); return { amount: half, text: `50% refund from the host: PKR ${half.toLocaleString('en-US')}` }; }
  return { amount: 0, text: 'Less than 24 hours to go, so no refund' };
}

/* ---------- Events ---------- */
const occurrence = (id, ts) => `${id}|${ts}`;

/** Spots taken per event date, summed from live bookings. Repeating events start each date from zero. */
async function takenMap(db, eventIds) {
  const rows = await db.bookings.aggregate([
    { $match: { type: 'event', itemId: { $in: eventIds }, status: { $in: ACTIVE } } },
    { $group: { _id: { id: '$itemId', ts: '$whenTs' }, qty: { $sum: '$qty' } } }
  ]);
  return new Map(rows.map((r) => [occurrence(r._id.id, r._id.ts), r.qty]));
}

/**
 * Initials of people behind a set of rows ({ key, userId }), for the small "who's going" circles.
 * Only people who switched the given privacy setting on are included, and only their initials leave the server.
 */
async function faceMap(db, rows, pref) {
  const people = await db.users.list({ id: { $in: rows.map((r) => r.userId) }, [`prefs.${pref}`]: true });
  const byId = new Map(people.map((u) => [u.id, u.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()]));
  const out = new Map();
  rows.forEach((r) => { if (!byId.has(r.userId)) return; const l = out.get(r.key) || []; if (l.length < 6) l.push(byId.get(r.userId)); out.set(r.key, l); });
  return out;
}

/** Turns event documents into what the app shows: next date, spots taken and left, coordinates, how guests pay. */
async function eventViews(db, events, now = Date.now()) {
  if (!events.length) return [];
  const ids = events.map((e) => e.id);
  const [taken, points, hosts, guests] = await Promise.all([
    takenMap(db, ids), areaPoints(db), db.hosts.list({ id: { $in: events.map((e) => e.host) } }),
    db.bookings.list({ type: 'event', itemId: { $in: ids }, status: 'confirmed', userId: { $type: 'string' } })
  ]);
  const faces = await faceMap(db, guests.map((b) => ({ key: occurrence(b.itemId, b.whenTs), userId: b.userId })), 'showAttendance');
  const hostById = new Map(hosts.map((h) => [h.id, h]));
  return events.map((e) => {
    const { ts, endTs } = eventTimes(e, now);
    const n = taken.get(occurrence(e.id, ts)) || 0;
    const p = pk(ts);
    const geo = coordsFor(points, e.city, e.area, e.lat, e.lng);
    const h = hostById.get(e.host);
    return {
      id: e.id, word: e.word, title: e.title, cat: e.cat, city: e.city, area: e.area, place: e.place,
      ts, endTs, dow: p.dow, hour: p.h,
      tiers: e.tiers, cap: e.cap, taken: n, left: Math.max(0, e.cap - n), going: faces.get(occurrence(e.id, ts)) || [],
      minPrice: Math.min(...e.tiers.map((t) => t.price)),
      free: e.tiers.every((t) => t.price === 0),
      host: e.host, age: e.age || 0, licensed: !!e.licensed, permit: e.permit || null,
      refund: e.refund, tags: e.tags || [], desc: e.desc, expect: e.expect || [], status: e.status, sample: e.source === 'seed',
      lat: geo.lat, lng: geo.lng, pinned: geo.precise, ownerId: e.ownerId || null, payWith: payoutPublic(e.payout || (h && h.payout))
    };
  });
}

async function eventView(db, e, now = Date.now()) { return (await eventViews(db, [e], now))[0]; }

async function publishedEvents(db, filter = {}, now = Date.now()) {
  return (await eventViews(db, await db.events.list({ ...filter, status: 'published' }), now))
    .filter((e) => e.endTs > now)
    .sort((a, b) => a.ts - b.ts);
}

/* ---------- Venues ---------- */
function slotKey(venueId, court, date, hour) { return `${venueId}|${court}|${date}|${hour}`; }

function slotPrice(venue, hour) { return hour >= 17 ? venue.peak : venue.price; }

function bookableDate(date, now = Date.now()) {
  const day = parseYmd(date);
  if (day === null) return false;
  const today = dayStartPk(now);
  return day >= today && day < today + 14 * DAY;
}

/** Slot states for venues on one date. A slot is taken only if a live booking or an unexpired hold says so. */
async function availability(db, venues, date, now = Date.now(), userId = null) {
  const day = parseYmd(date);
  const keys = [];
  venues.forEach((v) => v.courts.forEach((_, ci) => { for (let h = v.open; h < v.close; h++) keys.push(slotKey(v.id, ci, date, h)); }));
  const [booked, held] = await Promise.all([
    db.bookings.list({ slotKey: { $in: keys }, status: { $in: ACTIVE } }),
    db.holds.list({ slotKey: { $in: keys }, expiresAt: { $gt: now } })
  ]);
  const bookedKeys = new Set(booked.map((b) => b.slotKey));
  const holder = new Map(held.map((h) => [h.slotKey, h.userId]));
  const state = (key, h) => {
    if (day + h * 3600e3 <= now) return 'past';
    if (bookedKeys.has(key)) return 'booked';
    if (holder.has(key)) return holder.get(key) === userId ? 'yours' : 'held';
    return 'open';
  };
  const out = {};
  venues.forEach((v) => {
    out[v.id] = {
      open: v.open, close: v.close,
      courts: v.courts.map((_, ci) => {
        const row = [];
        for (let h = v.open; h < v.close; h++) row.push(state(slotKey(v.id, ci, date, h), h));
        return row;
      })
    };
  });
  return out;
}

async function venueViews(db, venues) {
  const ids = venues.map((v) => v.id);
  const [points, reviews] = await Promise.all([areaPoints(db), db.reviews.list({ venueId: { $in: ids } }, { sort: { createdAt: -1 } })]);
  return venues.map((v) => {
    const mine = reviews.filter((r) => r.venueId === v.id);
    const geo = coordsFor(points, v.city, v.area, v.lat, v.lng);
    const { payout, ...rest } = v;
    return { ...rest, ...ratingOf(mine), reviews: mine.slice(0, 20).map(reviewView), lat: geo.lat, lng: geo.lng, payWith: payoutPublic(payout) };
  });
}

/* ---------- Reviews ---------- */
const reviewView = (r) => ({ name: r.name, rating: r.rating, text: r.text, createdAt: r.createdAt, sample: r.source === 'seed' });
const ratingOf = (list) => ({ rating: list.length ? list.reduce((s, r) => s + r.rating, 0) / list.length : null, reviewCount: list.length });

/* ---------- Crews ---------- */
async function crewViews(db, crews) {
  const rows = await db.memberships.aggregate([{ $match: { crewId: { $in: crews.map((c) => c.id) } } }, { $group: { _id: '$crewId', n: { $sum: 1 } } }]);
  const members = new Map(rows.map((r) => [r._id, r.n]));
  const faces = await faceMap(db, (await db.memberships.list({ crewId: { $in: crews.map((c) => c.id) } })).map((m) => ({ key: m.crewId, userId: m.userId })), 'publicProfile');
  const plans = await db.events.list({ crewId: { $in: crews.map((c) => c.id) }, status: 'published' });
  return crews.map((c) => ({
    id: c.id, word: c.word, name: c.name, cat: c.cat, city: c.city, desc: c.desc, rules: c.rules,
    hosts: c.hosts || [], events: (c.events || []).concat(plans.filter((e) => e.crewId === c.id).map((e) => e.id)), visibility: c.visibility, featured: !!c.featured,
    createdAt: c.createdAt, members: members.get(c.id) || 0, faces: faces.get(c.id) || [], status: c.status, ownerId: c.ownerId || null,
    ownerName: c.ownerName || null
  }));
}
async function crewView(db, c) { return (await crewViews(db, [c]))[0]; }

/** Phone numbers never travel through chat. */
function maskContacts(text) {
  return String(text)
    .replace(/(\+92|0)3\d{2}[\s-]?\d{7}/g, '[number hidden]')
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]{2,}/g, '[email hidden]');
}

module.exports = {
  ACTIVE, isActive, payDeadline, PAY_WINDOW_MS, PAYOUT_METHODS, payoutPublic, refundFor, eventViews, eventView, publishedEvents,
  slotKey, slotPrice, bookableDate, availability, venueViews, reviewView, ratingOf,
  crewViews, crewView, maskContacts, ymd
};
