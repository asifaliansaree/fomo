'use strict';
const fs = require('fs');
const path = require('path');
const { randomId } = require('../lib/auth');
const { HttpError, Checker } = require('../lib/validate');
const { eventView, eventViews, isActive } = require('../lib/domain');
const { readPayout } = require('../lib/payout');
const { parseYmd, DAY } = require('../lib/time');

const PERMIT_TYPES = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' };
const MAX_PERMIT_BYTES = 2 * 1024 * 1024;

module.exports = function register({ route, uploadsDir }) {
  /** The signed-in member's own hosting numbers. Everyone can host; there are no separate organizer accounts. */
  const listings = (db, user) => db.events.list({ ownerId: user.id, status: { $ne: 'removed' } }, { sort: { createdAt: -1 } });

  route('GET', '/api/host/overview', async ({ db, user }) => {
    const mine = await listings(db, user);
    const bookings = await db.bookings.list({ type: 'event', itemId: { $in: mine.map((e) => e.id) } });
    const having = (status) => bookings.filter((b) => b.status === status);
    return {
      listings: mine.length,
      live: mine.filter((e) => e.status === 'published').length,
      inReview: mine.filter((e) => e.status === 'pending').length,
      guests: bookings.filter(isActive).reduce((s, b) => s + b.qty, 0),
      toConfirm: having('payment_sent').length,
      awaiting: having('awaiting_payment').length,
      received: having('confirmed').reduce((s, b) => s + b.total, 0)
    };
  }, { auth: true });

  route('GET', '/api/host/events', async ({ db, user }) => {
    const mine = await listings(db, user);
    const views = await eventViews(db, mine);
    return { events: views.map((v, i) => ({ ...v, payout: mine[i].payout || null, permitFile: mine[i].permitFile ? path.basename(mine[i].permitFile) : null, createdAt: mine[i].createdAt })) };
  }, { auth: true });

  route('POST', '/api/host/events', async ({ body, user, db }) => {
    const c = new Checker(body);
    const [cats, cities] = await Promise.all([db.categories.list(), db.cities.list({ live: true })]);
    const title = c.str('title', { min: 4, max: 70, label: 'an event title' });
    const cat = c.oneOf('cat', cats.map((x) => x.id), { label: 'category' });
    const city = c.oneOf('city', cities.map((x) => x.id), { label: 'city' });
    const area = c.str('area', { min: 2, max: 40, label: 'the area' });
    const place = c.str('place', { min: 4, max: 80, label: 'where people should go' });
    const day = parseYmd(body.date);
    const timeOk = typeof body.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(body.time);
    let startTs = null;
    if (day === null || !timeOk) c.fail('date', 'Pick a date and start time.');
    else {
      const [h, m] = body.time.split(':').map(Number);
      startTs = day + (h * 60 + m) * 6e4;
      if (startTs < Date.now() + 12 * 3600e3) c.fail('date', 'Pick a start at least 12 hours from now, so there is time to review it.');
      if (startTs > Date.now() + 180 * DAY) c.fail('date', 'Events can be listed up to 6 months ahead.');
    }
    const hours = c.int('hours', { min: 1, max: 12, label: 'duration in hours' });
    const price = c.int('price', { min: 0, max: 100000, label: 'price' });
    const cap = c.int('cap', { min: 2, max: 5000, label: 'capacity' });
    const age = c.oneOf('age', [0, 16, 18], { label: 'age limit' });
    const refund = c.oneOf('refund', ['full48', 'full24', 'free'], { label: 'refund rule' });
    const desc = c.str('desc', { min: 40, max: 600, label: 'a description' });
    // Paid events need the host's own payment details: guests pay the host directly, not FOMO.
    const payout = readPayout(c, body.payout, { required: (price || 0) > 0 });
    // Optional exact pin from the host's device, so "near me" can be precise. Must be in Pakistan.
    let lat = null, lng = null;
    if (body.lat != null || body.lng != null) {
      lat = Number(body.lat); lng = Number(body.lng);
      if (!(lat > 23 && lat < 37.5 && lng > 60 && lng < 78)) { c.fail('area', 'That map pin is outside Pakistan. Clear it or try again.'); lat = lng = null; }
    }
    // A plan can belong to one of the host's own crews, and then shows on that crew's page.
    const crewId = typeof body.crewId === 'string' && body.crewId ? body.crewId : null;
    if (crewId && !(await db.crews.has({ id: crewId, ownerId: user.id, status: 'published' }))) c.fail('crewId', 'Choose one of your own approved crews.');
    c.mustBeTrue('policy', 'Confirm the listing follows the content rules.');

    // Night events, 18+ events and big gatherings need a venue licence or NOC before they can go live.
    const needsPermit = cat === 'music' || age === 18 || (cap || 0) > 300;
    let permitBuf = null;
    const p = body.permit;
    if (p) {
      if (!PERMIT_TYPES[p.type] || typeof p.dataBase64 !== 'string') c.fail('permit', 'Upload a PDF, JPG or PNG.');
      else {
        permitBuf = Buffer.from(p.dataBase64, 'base64');
        if (!permitBuf.length || permitBuf.length > MAX_PERMIT_BYTES) c.fail('permit', 'The file must be under 2 MB.');
      }
    } else if (needsPermit) c.fail('permit', 'This event needs a venue licence or NOC before it can go live.');
    c.done();

    const id = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}-${randomId('x').slice(-5)}`;
    let permitFile = null;
    if (permitBuf) {
      // Stored outside /public, so it is never served to the browser.
      fs.mkdirSync(uploadsDir, { recursive: true });
      permitFile = path.join(uploadsDir, `${id}${PERMIT_TYPES[p.type]}`);
      fs.writeFileSync(permitFile, permitBuf);
    }
    const event = {
      id, word: title.split(/\s+/)[0].toLowerCase().slice(0, 12), title, cat, city, area, place,
      startTs, endTs: startTs + hours * 3600e3,
      tiers: [{ id: 'general', name: price ? 'General' : 'RSVP', price, note: '' }],
      cap, host: 'u:' + user.id, ownerId: user.id, crewId, age, licensed: !!permitBuf,
      payout: (price || 0) > 0 ? payout : null, lat, lng,
      permit: permitBuf ? 'Venue licence or NOC on file with FOMO' : null, permitFile,
      refund: price === 0 ? 'free' : refund, tags: [], desc, expect: [], status: 'pending', source: 'organizer', createdAt: Date.now()
    };
    await db.events.add(event);
    if (payout && body.savePayout !== false) await db.users.change({ id: user.id }, { $set: { payout } }); // remembered for the next listing
    return { event: await eventView(db, event), __status: 201 };
  }, { auth: true, bodyLimit: 3 * 1024 * 1024 });

  /** Update how guests pay for one of your events. Guests who already reserved see the new details too. */
  route('PATCH', '/api/host/events/:id/payout', async ({ params, body, user, db }) => {
    const c = new Checker(body);
    const payout = readPayout(c, body.payout, { required: true });
    c.done();
    const e = await db.events.change({ id: params.id, ownerId: user.id }, { $set: { payout } });
    if (!e) throw new HttpError(404, 'not_found', 'Listing not found.');
    await db.users.change({ id: user.id }, { $set: { payout } });
    return { ok: true, payout };
  }, { auth: true });
};
