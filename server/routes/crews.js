'use strict';
const { randomId } = require('../lib/auth');
const { HttpError, Checker } = require('../lib/validate');
const { crewView, maskContacts } = require('../lib/domain');

module.exports = function register({ route }) {
  async function findCrew(db, id, user) {
    const c = await db.crews.get({ id });
    if (!c || (c.status !== 'published' && !(user && (c.ownerId === user.id || user.role === 'admin')))) {
      throw new HttpError(404, 'not_found', 'That crew does not exist.');
    }
    return c;
  }
  const isMember = async (db, crewId, user) => user.role === 'admin' || db.memberships.has({ crewId, userId: user.id });
  /** Joining twice is harmless: the unique (crew, member) pair just stays as it is. */
  const join = (db, crewId, userId, role) => db.memberships.change({ crewId, userId }, { $setOnInsert: { crewId, userId, role, createdAt: Date.now() } }, { upsert: true });

  /** The founder decides who gets in. Sample crews have no owner account, so the admin acts for them. */
  async function managedCrew(db, id, user) {
    const c = await findCrew(db, id, user);
    if (c.ownerId ? c.ownerId !== user.id : user.role !== 'admin') throw new HttpError(403, 'forbidden', 'Only the crew’s founder can see join requests.');
    return c;
  }

  route('POST', '/api/crews', async ({ body, user, db }) => {
    const c = new Checker(body);
    const [cats, cities] = await Promise.all([db.categories.list(), db.cities.list({ live: true })]);
    const name = c.str('name', { min: 3, max: 60, label: 'a crew name' });
    const desc = c.str('desc', { min: 40, max: 280, label: 'a description' });
    const cat = c.oneOf('cat', cats.map((x) => x.id), { label: 'category' });
    const city = c.oneOf('city', cities.map((x) => x.id), { label: 'city' });
    const visibility = c.oneOf('visibility', ['Public', 'Members approve'], { label: 'joining rule' });
    const rules = Array.isArray(body.rules) ? body.rules.map((r) => String(r).trim()).filter(Boolean).slice(0, 8).map((r) => r.slice(0, 120)) : [];
    const first = typeof body.first === 'string' ? body.first.trim().slice(0, 80) : '';
    c.mustBeTrue('policy', 'Agree to the community rules to submit.');
    c.done();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'crew';
    const crew = {
      id: `${slug}-${randomId('x').slice(-5)}`, word: name.split(/\s+/)[0].toLowerCase().slice(0, 12), name, cat, city, desc, rules,
      visibility, hosts: [], events: [], featured: false, status: 'pending', ownerId: user.id, ownerName: user.name,
      firstEventIdea: first, createdAt: Date.now()
    };
    await db.crews.add(crew);
    await join(db, crew.id, user.id, 'owner');
    return { crew: await crewView(db, crew), __status: 201 };
  }, { auth: true });

  route('POST', '/api/crews/:id/join', async ({ params, user, db }) => {
    const c = await findCrew(db, params.id, user);
    if (c.visibility === 'Members approve' && c.ownerId !== user.id && !(await db.memberships.has({ crewId: c.id, userId: user.id }))) {
      // A request is not a membership: it opens nothing until the founder approves it.
      await db.joinRequests.change({ crewId: c.id, userId: user.id }, { $setOnInsert: { id: randomId('jr'), crewId: c.id, userId: user.id, name: user.name, createdAt: Date.now() } }, { upsert: true });
      return { crew: await crewView(db, c), joined: false, requested: true };
    }
    await join(db, c.id, user.id, 'member');
    return { crew: await crewView(db, c), joined: true, requested: false };
  }, { auth: true });

  route('GET', '/api/crews/:id/requests', async ({ params, user, db }) => {
    const c = await managedCrew(db, params.id, user);
    const open = await db.joinRequests.list({ crewId: c.id }, { sort: { createdAt: 1 } });
    return { requests: open.map((r) => ({ id: r.id, name: r.name, createdAt: r.createdAt })) };
  }, { auth: true });

  route('POST', '/api/crews/:id/requests/:requestId', async ({ params, body, user, db }) => {
    const c = await managedCrew(db, params.id, user);
    const ch = new Checker(body);
    const decision = ch.oneOf('decision', ['approve', 'decline'], { label: 'decision' });
    ch.done();
    const r = await db.joinRequests.get({ id: params.requestId, crewId: c.id });
    // Whoever removes the request acts on it, so two quick taps can't both count.
    if (!r || !(await db.joinRequests.remove({ id: r.id })).deletedCount) throw new HttpError(404, 'not_found', 'That request was withdrawn or already answered.');
    if (decision === 'approve') await join(db, c.id, r.userId, 'member');
    return { crew: await crewView(db, c), decision };
  }, { auth: true });

  route('POST', '/api/crews/:id/leave', async ({ params, user, db }) => {
    const c = await findCrew(db, params.id, user);
    await Promise.all([db.memberships.remove({ crewId: c.id, userId: user.id }), db.joinRequests.remove({ crewId: c.id, userId: user.id })]);
    return { crew: await crewView(db, c), joined: false, requested: false };
  }, { auth: true });

  /** Members-only: checked here on the server, not just hidden in the page. */
  route('GET', '/api/crews/:id/messages', async ({ params, user, db }) => {
    const c = await findCrew(db, params.id, user);
    if (!(await isMember(db, c.id, user))) throw new HttpError(403, 'members_only', 'Join the crew to read its chat.');
    const latest = await db.messages.list({ crewId: c.id }, { sort: { ts: -1 }, limit: 100 });
    return { messages: latest.reverse().map(({ userId, ...m }) => ({ ...m, me: userId === user.id })) };
  }, { auth: true });

  route('POST', '/api/crews/:id/messages', async ({ params, user, db, body }) => {
    const c = await findCrew(db, params.id, user);
    if (!(await isMember(db, c.id, user))) throw new HttpError(403, 'members_only', 'Join the crew to post in its chat.');
    const ch = new Checker(body);
    const words = ch.str('text', { min: 1, max: 500, label: 'a message' });
    ch.done();
    const msg = { id: randomId('m'), crewId: c.id, userId: user.id, name: user.name, text: maskContacts(words), ts: Date.now() };
    await db.messages.add(msg);
    return { message: { ...msg, me: true }, __status: 201 };
  }, { auth: true });

  route('POST', '/api/reports', async ({ body, user, db }) => {
    const c = new Checker(body);
    const targetType = c.oneOf('targetType', ['event', 'crew', 'venue', 'message', 'user'], { label: 'thing to report' });
    const targetId = c.str('targetId', { max: 80, label: 'what you are reporting' });
    const reason = c.str('reason', { min: 5, max: 500, label: 'what went wrong' });
    c.done();
    await db.reports.add({ id: randomId('r'), targetType, targetId, reason, userId: user.id, status: 'open', createdAt: Date.now() });
    return { ok: true, message: 'Thanks. The trust team reviews every report.', __status: 201 };
  }, { auth: true });

  route('POST', '/api/venues/:id/messages', async ({ params, body, user, db }) => {
    if (!(await db.venues.has({ id: params.id }))) throw new HttpError(404, 'not_found', 'That venue does not exist.');
    const c = new Checker(body);
    const words = c.str('text', { min: 5, max: 500, label: 'your question' });
    c.done();
    await db.venueMessages.add({ id: randomId('vm'), venueId: params.id, userId: user.id, name: user.name, text: maskContacts(words), createdAt: Date.now() });
    return { ok: true, message: 'Sent. The team that looks after this venue sees it in the admin console. Replies inside fomo aren’t available yet.', __status: 201 };
  }, { auth: true });

  route('POST', '/api/venue-requests', async ({ body, user, db }) => {
    const c = new Checker(body);
    const name = c.str('name', { min: 3, max: 60, label: 'the venue name' });
    const phone = c.phone('phone');
    const sport = c.str('sport', { max: 30, label: 'the sport' });
    const area = c.str('area', { min: 2, max: 60, label: 'the area' });
    c.done();
    await db.venueRequests.add({ id: randomId('vr'), name, phone, sport, area, userId: user.id, status: 'new', createdAt: Date.now() });
    return { ok: true, message: 'Request saved. The venue team sees it in the trust console.', __status: 201 };
  }, { auth: true });
};
