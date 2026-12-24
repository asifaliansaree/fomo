'use strict';
const crypto = require('crypto');
const { randomId } = require('../lib/auth');
const { isDuplicate, text, inTurn } = require('../lib/db');
const { HttpError, Checker } = require('../lib/validate');
const { ACTIVE, eventView, slotKey, slotPrice, bookableDate, refundFor, isActive, payDeadline } = require('../lib/domain');
const { parseYmd } = require('../lib/time');

const HOLD_MS = 10 * 60e3;

function bookingRef() {
  return 'FOMO-' + crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
}

/** Loads the listings behind some bookings. Returns a lookup: who runs each one, and where the guest sends money. */
async function listingsFor(db, bookings) {
  const ids = (type) => bookings.filter((b) => b.type === type).map((b) => b.itemId);
  const [events, venues] = await Promise.all([db.events.list({ id: { $in: ids('event') } }), db.venues.list({ id: { $in: ids('venue') } })]);
  const [hosts, owners] = await Promise.all([db.hosts.list({ id: { $in: events.map((e) => e.host) } }), db.users.list({ id: { $in: events.map((e) => e.ownerId).filter(Boolean) } })]);
  return (b) => {
    if (b.type === 'event') {
      const e = events.find((x) => x.id === b.itemId);
      if (!e) return { ownerId: null, payout: null, hostName: 'The host' };
      const h = hosts.find((x) => x.id === e.host);
      const who = h || owners.find((u) => u.id === e.ownerId);
      return { ownerId: e.ownerId || null, payout: e.payout || (h && h.payout) || null, hostName: who ? who.name : 'The host' };
    }
    const v = venues.find((x) => x.id === b.itemId);
    return { ownerId: v ? v.ownerId || null : null, payout: v ? v.payout || null : null, hostName: v ? v.name : 'The venue' };
  };
}

/** Owners manage their own listings. Sample listings with no owner account are handled by the one admin. */
async function canManage(db, user, b) {
  const { ownerId } = (await listingsFor(db, [b]))(b);
  return ownerId ? ownerId === user.id : user.role === 'admin';
}

/** Bookings as their guest sees them: with the host's payment details once a spot is reserved. */
async function guestViews(db, bookings, now = Date.now()) {
  const [listing, reviews] = await Promise.all([listingsFor(db, bookings), db.reviews.list({ bookingRef: { $in: bookings.map((b) => b.ref) } })]);
  const reviewed = new Map(reviews.map((r) => [r.bookingRef, r.rating]));
  return bookings.map((b) => {
    const l = listing(b);
    const { orderKey, remindedAt, reminderTries, reminderRetryAt, ...pub } = b;
    const out = { ...pub, hostName: l.hostName, refundPreview: isActive(b) && b.whenTs > now ? refundFor(b, now) : null, reviewed: reviewed.get(b.ref) || null };
    if (b.total > 0 && isActive(b)) out.payTo = l.payout;
    if (b.status === 'awaiting_payment') out.payBy = payDeadline(b);
    return out;
  });
}
const guestView = async (db, b, now) => (await guestViews(db, [b], now))[0];

const step = (status, by, ts = Date.now()) => ({ history: { ts, status, by } });

module.exports = function register({ route }) {
  /** Step 1 of a court booking: hold the slot for 10 minutes while the person fills in details. */
  route('POST', '/api/holds', async ({ body, user, db }) => {
    const c = new Checker(body);
    const venue = await db.venues.get({ id: text(body.venueId) });
    if (!venue) c.fail('venueId', 'Choose a venue.');
    const court = c.int('court', { min: 0, max: venue ? venue.courts.length - 1 : 0, label: 'court' });
    if (!bookableDate(body.date)) c.fail('date', 'Pick a date from today up to 13 days ahead.');
    const hour = c.int('hour', { min: venue ? venue.open : 0, max: venue ? venue.close - 1 : 23, label: 'time slot' });
    c.done();

    const now = Date.now();
    const key = slotKey(venue.id, court, body.date, hour);
    const taken = () => new HttpError(409, 'slot_unavailable', 'Someone just took that slot. Pick another one.');
    const whenTs = parseYmd(body.date) + hour * 3600e3;
    if (whenTs <= now || await db.bookings.has({ slotKey: key, status: { $in: ACTIVE } })) throw taken();

    await db.holds.remove({ slotKey: key, expiresAt: { $lte: now } });
    const price = slotPrice(venue, hour);
    const hold = {
      id: randomId('h'), userId: user.id, venueId: venue.id, court, courtName: venue.courts[court], date: body.date, hour, slotKey: key,
      whenTs, price, total: price, expiresAt: now + HOLD_MS, createdAt: now
    };
    // The unique index on slotKey decides who wins if two people tap the same slot at once.
    try { await db.holds.add(hold); } catch (err) {
      if (!isDuplicate(err)) throw err;
      const mine = await db.holds.get({ slotKey: key, userId: user.id });
      if (!mine) throw taken();
      return { hold: mine };
    }
    await db.holds.remove({ userId: user.id, id: { $ne: hold.id } }); // one hold per person at a time
    return { hold, __status: 201 };
  }, { auth: true });

  route('DELETE', '/api/holds/:id', async ({ params, user, db }) => {
    await db.holds.remove({ id: params.id, userId: user.id });
    return { ok: true };
  }, { auth: true });

  /** Works out what an event order is for, and checks there is room. Runs one at a time per event. */
  async function eventOrder(db, user, body, now) {
    const e = await db.events.get({ id: text(body.eventId), status: 'published' });
    if (!e) throw new HttpError(404, 'not_found', 'That event is no longer available.');
    const view = await eventView(db, e, now);
    if (view.endTs < now) throw new HttpError(409, 'event_over', 'That event has already happened.');
    if (e.ownerId === user.id) throw new HttpError(409, 'own_listing', 'This is your own event. Share it so others can join.');
    const tier = e.tiers.find((t) => t.id === body.tierId);
    const c = new Checker(body);
    if (!tier) c.fail('tierId', 'Choose a ticket type.');
    const qty = c.int('qty', { min: 1, max: 6, label: 'quantity' });
    if (view.age && body.ageConfirmed !== true) c.fail('ageConfirmed', `Confirm everyone is ${view.age} or older.`);
    c.done();
    if (view.left < qty) throw new HttpError(409, 'sold_out', view.left ? `Only ${view.left} spot${view.left === 1 ? '' : 's'} left.` : 'Those spots just sold out.');
    return { itemId: e.id, title: e.title, place: `${e.place}, ${e.area}`, whenTs: view.ts, line: `${tier.name} × ${qty}`, qty, subtotal: tier.price * qty, refund: e.refund };
  }

  /** Turns this person's 10-minute hold into an order. */
  async function venueOrder(db, user, body, now) {
    const hold = await db.holds.get({ id: text(body.holdId), userId: user.id });
    if (!hold || hold.expiresAt < now) throw new HttpError(410, 'hold_expired', 'Your 10-minute hold ran out and the slot was released. Pick it again.');
    const venue = await db.venues.get({ id: hold.venueId });
    return { itemId: venue.id, slotKey: hold.slotKey, holdId: hold.id, title: `${venue.name} · ${hold.courtName}`, place: venue.address, whenTs: hold.whenTs, line: `1 hour from ${hold.hour}:00`, qty: 1, subtotal: hold.price, refund: 'venue' };
  }

  /**
   * Reserves a spot. Free plans are confirmed straight away. Paid plans are reserved and wait for the
   * guest to pay the host directly; FOMO never touches the money. The idempotency key makes a
   * double-tap return the same booking instead of reserving twice.
   */
  route('POST', '/api/orders', ({ body, user, db }) => {
    const c = new Checker(body);
    const key = c.str('idempotencyKey', { min: 8, max: 80, label: 'an idempotency key' });
    const type = c.oneOf('type', ['event', 'venue'], { label: 'booking type' });
    const name = c.str('name', { min: 2, max: 60, label: 'the name on the booking' });
    const phone = c.phone('phone');
    const email = c.email('email');
    c.done();
    const orderKey = `${user.id}:${key}`;

    // Counting spots and adding a booking has to happen without another order for the same event in between.
    return inTurn(type === 'event' ? `event:${text(body.eventId)}` : `hold:${text(body.holdId)}`, async () => {
      const prior = await db.bookings.get({ orderKey });
      if (prior) return { booking: await guestView(db, prior), idempotent: true };

      const now = Date.now();
      const { holdId, ...order } = { slotKey: null, ...(await (type === 'event' ? eventOrder : venueOrder)(db, user, body, now)) };
      order.type = type;
      order.total = order.subtotal; // no platform fee: FOMO is free for guests and hosts
      if (order.total > 0 && !(await listingsFor(db, [order]))(order).payout) {
        throw new HttpError(409, 'no_payout', 'The host hasn’t added payment details yet, so this can’t be reserved. Try again later or message them.');
      }
      const status = order.total > 0 ? 'awaiting_payment' : 'confirmed';
      const booking = {
        ref: bookingRef(), orderKey, userId: user.id, ...order, contact: { name, phone, email },
        status, payment: null, history: [step(status, 'guest', now).history], createdAt: now
      };
      try { await db.bookings.add(booking); } catch (err) {
        if (isDuplicate(err, 'orderKey')) return { booking: await guestView(db, await db.bookings.get({ orderKey })), idempotent: true };
        if (isDuplicate(err, 'slotKey')) throw new HttpError(409, 'slot_unavailable', 'That slot was just taken by someone else.');
        throw err;
      }
      if (holdId) await db.holds.remove({ id: holdId });
      console.log(`[booking] ${booking.ref} ${booking.title} · PKR ${booking.total} · ${booking.status}`);
      return { booking: await guestView(db, booking, now), __status: 201 };
    });
  }, { auth: true });

  async function myBooking(db, ref, user) {
    const b = await db.bookings.get({ ref, userId: user.id });
    if (!b) throw new HttpError(404, 'not_found', 'Booking not found.');
    return b;
  }

  route('GET', '/api/bookings/:ref', async ({ params, user, db }) => ({ booking: await guestView(db, await myBooking(db, params.ref, user)) }), { auth: true });

  /** The guest tells the host they've paid, with the transaction ID from their wallet or bank app. */
  route('POST', '/api/bookings/:ref/paid', async ({ params, body, user, db }) => {
    const c = new Checker(body);
    const txnId = c.str('txnId', { min: 4, max: 40, label: 'the transaction ID' });
    const from = c.str('from', { min: 2, max: 60, required: false, label: 'the sender name or number' });
    c.done();
    const now = Date.now();
    const b = await db.bookings.change(
      { ref: params.ref, userId: user.id, status: 'awaiting_payment' },
      { $set: { status: 'payment_sent', payment: { txnId, from: from || null, sentAt: now }, hostNote: null }, $push: step('payment_sent', 'guest', now) }
    );
    if (!b) {
      const cur = await myBooking(db, params.ref, user);
      throw new HttpError(409, 'not_awaiting', cur.status === 'payment_sent' ? 'You already told the host. They’ll confirm soon.' : 'This booking isn’t waiting for a payment.');
    }
    return { booking: await guestView(db, b) };
  }, { auth: true });

  route('POST', '/api/bookings/:ref/cancel', async ({ params, user, db }) => {
    const cur = await myBooking(db, params.ref, user);
    const now = Date.now();
    if (!isActive(cur)) throw new HttpError(409, 'not_cancellable', 'This booking is already closed.');
    if (cur.whenTs <= now) throw new HttpError(409, 'not_cancellable', 'This plan has already started.');
    const r = refundFor(cur, now);
    // Only goes through if the status is still the one the refund was worked out for.
    const b = await db.bookings.change(
      { ref: cur.ref, userId: user.id, status: cur.status },
      { $set: { status: 'cancelled', refundAmount: r.amount, refundNote: r.amount ? `${r.text}. The host sends it back to you directly.` : r.text, cancelledAt: now }, $push: step('cancelled', 'guest', now) }
    );
    if (!b) throw new HttpError(409, 'changed', 'This booking just changed. Reload the page and try again.');
    return { booking: await guestView(db, b) };
  }, { auth: true });

  /** A rating from someone who went: one per confirmed booking, after the plan has started. */
  route('POST', '/api/bookings/:ref/review', async ({ params, body, user, db }) => {
    const c = new Checker(body);
    const rating = c.int('rating', { min: 1, max: 5, label: 'a rating' });
    const words = c.str('text', { min: 10, max: 400, label: 'your review' });
    c.done();
    const b = await myBooking(db, params.ref, user);
    if (b.status !== 'confirmed' || b.whenTs > Date.now()) throw new HttpError(409, 'not_attended', 'You can review a plan once you’ve been.');
    const event = b.type === 'event' ? await db.events.get({ id: b.itemId }) : null;
    try {
      await db.reviews.add({
        id: randomId('rv'), venueId: b.type === 'venue' ? b.itemId : null, eventId: event ? event.id : null, hostId: event ? event.host : null,
        bookingRef: b.ref, userId: user.id, name: user.name.split(/\s+/)[0], rating, text: words, source: 'guest', createdAt: Date.now()
      });
    } catch (err) {
      if (isDuplicate(err, 'bookingRef')) throw new HttpError(409, 'already_reviewed', 'You’ve already reviewed this one.');
      throw err;
    }
    return { booking: await guestView(db, b), __status: 201 };
  }, { auth: true });

  /* ---------- Host side: who's coming and who has paid ---------- */

  route('GET', '/api/host/bookings', async ({ db, user }) => {
    // The admin also looks after sample listings, which have no owner account.
    const owned = { ownerId: user.role === 'admin' ? { $in: [user.id, null] } : user.id };
    const [events, venues] = await Promise.all([db.events.list(owned), db.venues.list(owned)]);
    const list = await db.bookings.list({ $or: [{ type: 'event', itemId: { $in: events.map((e) => e.id) } }, { type: 'venue', itemId: { $in: venues.map((v) => v.id) } }] }, { sort: { whenTs: 1 } });
    return {
      bookings: list
        .sort((a, b) => (b.status === 'payment_sent') - (a.status === 'payment_sent') || a.whenTs - b.whenTs)
        .map((b) => ({
          ref: b.ref, type: b.type, itemId: b.itemId, title: b.title, whenTs: b.whenTs, line: b.line, qty: b.qty, total: b.total,
          status: b.status, payment: b.payment, hostNote: b.hostNote || null, guest: b.contact, createdAt: b.createdAt,
          payBy: b.status === 'awaiting_payment' ? payDeadline(b) : null
        }))
    };
  }, { auth: true });

  /**
   * confirm: the money arrived, the spot is confirmed.
   * not_received: nothing arrived yet; the guest is asked to check and resend the details.
   * release: cancel the reservation and free the spot.
   */
  route('POST', '/api/host/bookings/:ref/decision', async ({ params, body, user, db }) => {
    const c = new Checker(body);
    const action = c.oneOf('action', ['confirm', 'not_received', 'release'], { label: 'action' });
    const note = c.str('note', { max: 200, required: false, label: 'a note' });
    c.done();
    const b = await db.bookings.get({ ref: params.ref });
    if (!b || !(await canManage(db, user, b))) throw new HttpError(404, 'not_found', 'Booking not found.');
    if (!isActive(b)) throw new HttpError(409, 'closed', 'This booking is already closed.');
    if (action === 'confirm' && b.status === 'confirmed') return { ok: true, status: b.status };
    if (action === 'not_received' && b.status !== 'payment_sent') throw new HttpError(409, 'not_sent', 'The guest hasn’t marked this as paid yet.');

    const now = Date.now();
    const set = {
      confirm: { status: 'confirmed', confirmedAt: now, hostNote: null },
      // Restarting the clock halfway gives them time to sort it out.
      not_received: { status: 'awaiting_payment', createdAt: Math.max(b.createdAt, now - 12 * 3600e3), hostNote: note || 'The host hasn’t received this payment yet. Check the transaction ID and account details.' },
      release: { status: 'declined', hostNote: note || 'The host released this reservation.' }
    }[action];
    const done = await db.bookings.change({ ref: b.ref, status: b.status }, { $set: set, $push: step(set.status, 'host', now) });
    if (!done) throw new HttpError(409, 'changed', 'This booking just changed. Reload the page and try again.');
    console.log(`[host] ${action} ${b.ref}`);
    return { ok: true, status: set.status };
  }, { auth: true });
};

module.exports.guestViews = guestViews;
