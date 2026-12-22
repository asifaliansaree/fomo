'use strict';
const { ACTIVE, inTurn } = require('./db');

/**
 * Takes events down and cancels the upcoming bookings on them. Events are marked "removed", never erased,
 * so guests keep a record of what they booked. Runs in the same queue as new orders for each event, so
 * nobody can reserve a spot while it is closing. Safe to run twice. Returns how many bookings were cancelled.
 */
async function closeListings(db, events, note, now = Date.now()) {
  let cancelled = 0;
  for (const e of events) {
    cancelled += await inTurn(`event:${e.id}`, async () => {
      await db.events.change({ id: e.id }, { $set: { status: 'removed' } });
      const out = await db.bookings.changeAll(
        { type: 'event', itemId: e.id, status: { $in: ACTIVE }, whenTs: { $gt: now } },
        { $set: { status: 'cancelled', refundNote: note, cancelledAt: now }, $push: { history: { ts: now, status: 'cancelled', by: 'host' } } }
      );
      return out.modifiedCount;
    });
  }
  return cancelled;
}

module.exports = { closeListings };
