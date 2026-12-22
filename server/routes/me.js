'use strict';
const auth = require('../lib/auth');
const { HttpError, Checker } = require('../lib/validate');
const { ACTIVE, refundFor, isActive } = require('../lib/domain');
const { readPayout } = require('../lib/payout');
const { guestViews } = require('./bookings');

module.exports = function register({ route }) {
  route('GET', '/api/me/bookings', async ({ db, user }) => ({
    bookings: await guestViews(db, await db.bookings.list({ userId: user.id }, { sort: { whenTs: 1 } }))
  }), { auth: true });

  route('PUT', '/api/me/saved/:eventId', async ({ params, user, db }) => {
    if (!(await db.events.has({ id: params.eventId, status: 'published' }))) throw new HttpError(404, 'not_found', 'That event does not exist.');
    const u = await db.users.change({ id: user.id }, { $addToSet: { saved: params.eventId } });
    return { saved: u.saved };
  }, { auth: true });

  route('DELETE', '/api/me/saved/:eventId', async ({ params, user, db }) => {
    const u = await db.users.change({ id: user.id }, { $pull: { saved: params.eventId } });
    return { saved: u.saved };
  }, { auth: true });

  route('PATCH', '/api/me/prefs', async ({ body, user, db }) => {
    const allowed = ['publicProfile', 'showAttendance', 'reminders'];
    const set = {};
    Object.keys(body || {}).forEach((k) => {
      if (!allowed.includes(k) || typeof body[k] !== 'boolean') throw new HttpError(422, 'invalid_input', `Unknown or invalid setting: ${k}.`);
      set[`prefs.${k}`] = body[k];
    });
    if (!Object.keys(set).length) return { prefs: user.prefs };
    return { prefs: (await db.users.change({ id: user.id }, { $set: set })).prefs };
  }, { auth: true });

  /** Your default "how guests pay me" details, used to pre-fill new listings. */
  route('PUT', '/api/me/payout', async ({ body, user, db }) => {
    const c = new Checker(body);
    const payout = readPayout(c, body.payout, { required: true });
    c.done();
    await db.users.change({ id: user.id }, { $set: { payout } });
    return { payout };
  }, { auth: true });

  /**
   * Deletes the account. Past bookings are kept for the organizer's records but no longer linked to a person.
   * Every step can safely run twice, and the account goes last: if the server stops halfway, trying again finishes the job.
   */
  route('DELETE', '/api/me', async (ctx) => {
    const { user, db } = ctx;
    const now = Date.now();

    // Their own listings come down; guests already booked are told the host cancelled.
    const mine = (await db.events.list({ ownerId: user.id })).map((e) => e.id);
    await db.events.changeAll({ ownerId: user.id }, { $set: { status: 'removed' } });
    await db.bookings.changeAll(
      { type: 'event', itemId: { $in: mine }, status: { $in: ACTIVE }, whenTs: { $gt: now } },
      { $set: { status: 'cancelled', refundNote: 'The host closed their account and cancelled this plan. Anything you paid should be returned by the host.', cancelledAt: now }, $push: { history: { ts: now, status: 'cancelled', by: 'host' } } }
    );

    for (const b of await db.bookings.list({ userId: user.id })) {
      const set = { userId: null, contact: null };
      if (isActive(b) && b.whenTs > now) { const r = refundFor(b, now); Object.assign(set, { status: 'cancelled', refundAmount: r.amount, refundNote: r.text + ' (account deleted)', cancelledAt: now }); }
      await db.bookings.change({ ref: b.ref }, { $set: set, $unset: { orderKey: '' } });
    }
    const theirs = { userId: user.id };
    await Promise.all([
      db.memberships.remove(theirs), db.holds.remove(theirs),
      db.messages.changeAll(theirs, { $set: { userId: null, name: 'Former member' } }),
      db.reviews.changeAll(theirs, { $set: { userId: null, name: 'Former member' } }),
      db.venueMessages.changeAll(theirs, { $set: { userId: null, name: 'Former member' } }),
      db.reports.changeAll(theirs, { $set: { userId: null } }),
      db.crews.changeAll({ ownerId: user.id }, { $set: { ownerName: 'Former member' } })
    ]);
    await db.sessions.remove(theirs);
    await db.users.remove({ id: user.id });
    await db.audit.add({ id: auth.randomId('a'), actor: 'system', action: 'Deleted account at the owner’s request', target: user.id, ts: now });
    ctx.headers['Set-Cookie'] = auth.clearCookie(ctx.secure);
    return { ok: true };
  }, { auth: true });
};
