'use strict';
const { randomId } = require('../lib/auth');
const { text } = require('../lib/db');
const { HttpError, Checker } = require('../lib/validate');
const { eventViews, crewViews } = require('../lib/domain');

module.exports = function register({ route }) {
  const staff = { auth: true, role: 'admin' };
  const newest = { sort: { createdAt: -1 } };

  route('GET', '/api/admin/queue', async ({ db }) => {
    const [verifications, events, crews, reports, venueRequests, venueMessages, audit, venues] = await Promise.all([
      db.verifications.list(), db.events.list({ source: 'organizer' }, newest), db.crews.list({ ownerId: { $type: 'string' } }, newest),
      db.reports.list({}, newest), db.venueRequests.list({}, newest), db.venueMessages.list({}, { ...newest, limit: 50 }), db.audit.list({}, { sort: { ts: -1 }, limit: 50 }), db.venues.list()
    ]);
    const owners = new Map((await db.users.list({ id: { $in: events.map((e) => e.ownerId) } })).map((u) => [u.id, u.name]));
    const venueName = new Map(venues.map((v) => [v.id, v.name]));
    return {
      verifications,
      events: (await eventViews(db, events)).map((v, i) => ({ ...v, ownerName: owners.get(events[i].ownerId) || 'Deleted account', hasPermit: !!events[i].permitFile, createdAt: events[i].createdAt })),
      crews: await crewViews(db, crews),
      reports, venueRequests, audit,
      venueMessages: venueMessages.map((m) => ({ id: m.id, venue: venueName.get(m.venueId) || m.venueId, name: m.name, text: m.text, createdAt: m.createdAt }))
    };
  }, staff);

  route('POST', '/api/admin/decisions', async ({ body, user, db }) => {
    const c = new Checker(body);
    const kind = c.oneOf('kind', ['verification', 'event', 'crew', 'report'], { label: 'item type' });
    const decision = c.oneOf('decision', ['approved', 'rejected', 'resolved', 'dismissed', 'pending'], { label: 'decision' });
    c.done();
    let next;
    if (kind === 'report') {
      if (!['resolved', 'dismissed', 'pending'].includes(decision)) throw new HttpError(422, 'invalid_input', 'Reports are resolved or dismissed.');
      next = decision === 'pending' ? 'open' : decision;
    } else {
      if (!['approved', 'rejected', 'pending'].includes(decision)) throw new HttpError(422, 'invalid_input', 'Choose approve or reject.');
      // An approved event or crew is published; that is what makes it appear in Discover.
      next = (kind === 'event' || kind === 'crew') && decision === 'approved' ? 'published' : decision;
    }
    const table = { verification: db.verifications, event: db.events, crew: db.crews, report: db.reports }[kind];
    // A listing its owner has taken down stays down.
    const item = await table.change({ id: text(body.id), status: { $ne: 'removed' } }, { $set: { status: next } });
    if (!item) throw new HttpError(404, 'not_found', 'That item no longer exists.');
    // The badge on a host's listings follows the decision.
    if (kind === 'verification' && item.hostId) await db.hosts.change({ id: item.hostId }, { $set: { verified: next === 'approved' } });
    await db.audit.add({ id: randomId('a'), actor: user.name, actorId: user.id, action: `${decision === 'pending' ? 'Reopened' : decision.charAt(0).toUpperCase() + decision.slice(1)} ${kind}`, target: item.title || item.name || item.subject || item.targetId, ts: Date.now() });
    return { ok: true, status: next };
  }, staff);
};
