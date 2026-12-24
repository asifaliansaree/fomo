'use strict';
const { publicMe } = require('../lib/auth');
const { HttpError, Checker } = require('../lib/validate');
const { publishedEvents, eventView, availability, bookableDate, venueViews, crewViews, ratingOf, reviewView, ACTIVE } = require('../lib/domain');
const { areaPoints, areaList } = require('../lib/geo');
const { rateLimiter } = require('../lib/http');
const { isDemo } = require('../seed/demo');

/** Public host cards: ratings and event counts are worked out from reviews and listings, and payout details are stripped. */
async function hostCards(db, events) {
  const ids = events.filter((e) => e.host.startsWith('u:')).map((e) => e.host.slice(2));
  const [hosts, members, reviews, listed] = await Promise.all([
    db.hosts.list(), db.users.list({ id: { $in: ids } }), db.reviews.list({ hostId: { $type: 'string' } }, { sort: { createdAt: -1 } }),
    db.events.aggregate([{ $match: { status: 'published' } }, { $group: { _id: '$host', n: { $sum: 1 } } }])
  ]);
  const count = new Map(listed.map((r) => [r._id, r.n]));
  const numbers = (id) => { const own = reviews.filter((x) => x.hostId === id); const r = ratingOf(own); return { rating: r.rating, reviews: r.reviewCount, latest: own.slice(0, 3).map(reviewView), hosted: count.get(id) || 0 }; };
  const out = {};
  hosts.forEach(({ id, payout, ...pub }) => { out[id] = { ...pub, ...numbers(id) }; });
  // Members who host get a card generated from their account.
  members.forEach((u) => { out['u:' + u.id] = { name: u.name, kind: 'Organizer', verified: !!u.idVerified, since: new Date(u.createdAt).getFullYear(), bio: '', ...numbers('u:' + u.id) }; });
  return out;
}

module.exports = function register(deps) {
  const { store, route } = deps;
  route('GET', '/api/health', async () => { await store.ping(); return { ok: true, database: 'connected', time: Date.now() }; });

  /** Everything the app needs on first load, in one request. All of it is read from MongoDB. */
  route('GET', '/api/bootstrap', async ({ db, user }) => {
    const now = Date.now();
    const [me, cities, points, categories, policies, collections, faqs, events, crews, venues, members, booked] = await Promise.all([
      publicMe(db, user), db.cities.list(), areaPoints(db), db.categories.list(), db.refundPolicies.list(),
      db.collections.list({}, { sort: { order: 1 } }), db.faqs.list({}, { sort: { order: 1 } }), publishedEvents(db, {}, now),
      db.crews.list(user ? { $or: [{ status: 'published' }, { ownerId: user.id }] } : { status: 'published' }).then((l) => crewViews(db, l)),
      db.venues.list().then((l) => venueViews(db, l)),
      db.users.count({ role: 'member' }),
      db.bookings.count({ status: { $in: ACTIVE }, whenTs: { $gt: now } })
    ]);
    return {
      now, me, cities, areas: areaList(points), areaPoints: points, categories,
      hosts: await hostCards(db, events),
      refundPolicies: Object.fromEntries(policies.map((p) => [p.id, p.text])),
      collections, faqs, events, crews, venues,
      stats: { members, booked },
      demo: isDemo()
    };
  });

  const limitNames = rateLimiter(deps.rateFactor ? 20 * deps.rateFactor : 20, 60e3);
  /** The name of the place someone is at, for the "near …" label. POST keeps positions out of web addresses and logs. */
  route('POST', '/api/location/name', async ({ body, ip }) => {
    limitNames(ip);
    const { lat, lng } = body;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) throw new HttpError(422, 'invalid_position', 'Send lat and lng as numbers.');
    return { name: await deps.placeName(lat, lng) };
  });

  route('GET', '/api/events', async ({ db, query }) => {
    const filter = {};
    if (query.city) filter.city = query.city;
    if (query.cat) filter.cat = query.cat;
    return { events: await publishedEvents(db, filter) };
  });

  route('GET', '/api/events/:id', async ({ db, params }) => {
    const e = await db.events.get({ id: params.id, status: 'published' });
    if (!e) throw new HttpError(404, 'not_found', 'That event does not exist or has ended.');
    return { event: await eventView(db, e) };
  });

  route('GET', '/api/availability', async ({ db, query, user }) => {
    if (!bookableDate(query.date)) throw new HttpError(422, 'invalid_date', 'Pick a date from today up to 13 days ahead (YYYY-MM-DD).');
    return { date: query.date, venues: await availability(db, await db.venues.list(), query.date, Date.now(), user && user.id) };
  });

  route('POST', '/api/newsletter', async ({ body, db }) => {
    const c = new Checker(body);
    const email = c.email('email');
    c.done();
    await db.newsletter.change({ email }, { $setOnInsert: { email, createdAt: Date.now() } }, { upsert: true });
    return { ok: true, message: 'You’re on the list. Weekly emails haven’t started yet.' };
  });

  /* Plain pages for search engines. */
  const origin = deps.siteUrl;
  deps.pages = {
    '/robots.txt': () => ({ type: 'text/plain; charset=utf-8', body: `User-agent: *\nDisallow: /account\nDisallow: /checkout\nDisallow: /admin\nDisallow: /host\nSitemap: ${origin}/sitemap.xml\n` }),
    '/sitemap.xml': async () => {
      const { db } = store;
      const [events, venues, crews] = await Promise.all([publishedEvents(db), db.venues.list(), db.crews.list({ status: 'published' })]);
      const urls = ['/', '/discover', '/events', '/venues', '/crews', '/safety', '/help']
        .concat(events.map((e) => '/events/' + e.id), venues.map((v) => '/venues/' + v.id), crews.map((c) => '/crews/' + c.id));
      return { type: 'application/xml', body: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${origin}${u}</loc></url>`).join('\n')}\n</urlset>\n` };
    }
  };
};
