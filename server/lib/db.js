'use strict';
const { MongoClient } = require('mongodb');

const DEFAULT_URI = 'mongodb://127.0.0.1:27017';
const DEFAULT_DB = 'fomo';
/** Booking statuses that occupy a spot. The unique slot index below depends on this list. */
const ACTIVE = ['awaiting_payment', 'payment_sent', 'confirmed'];

const COLLECTIONS = [
  'users', 'sessions', 'challenges', 'resets',                         // accounts
  'cities', 'areas', 'categories', 'refundPolicies', 'collections', 'faqs', // reference content
  'hosts', 'events', 'crews', 'memberships', 'joinRequests', 'messages', 'venues', 'reviews',
  'holds', 'bookings',                                                 // reservations
  'reports', 'verifications', 'venueRequests', 'venueMessages', 'newsletter', 'audit', 'meta'
];

/**
 * The rules the database itself enforces. fomo runs on a standalone MongoDB server, which has no
 * multi-document transactions, so "only one of these may exist" is a unique index, never just a check in code.
 */
const INDEXES = {
  users: [[{ id: 1 }, { unique: true }],
    // People sign up with an email or a phone, so either can be missing: each index covers only accounts that have one.
    [{ email: 1 }, { unique: true, name: 'one_account_per_email', partialFilterExpression: { email: { $type: 'string' } } }],
    [{ phone: 1 }, { unique: true, name: 'one_account_per_phone', partialFilterExpression: { phoneLogin: true } }]],
  sessions: [[{ tokenHash: 1 }, { unique: true }], [{ userId: 1 }], [{ expiresAt: 1 }]],
  challenges: [[{ id: 1 }, { unique: true }], [{ contact: 1 }]],
  resets: [[{ tokenHash: 1 }, { unique: true }], [{ userId: 1 }], [{ expiresAt: 1 }]],
  cities: [[{ id: 1 }, { unique: true }]],
  areas: [[{ city: 1, name: 1 }, { unique: true }]],
  categories: [[{ id: 1 }, { unique: true }]],
  refundPolicies: [[{ id: 1 }, { unique: true }]],
  collections: [[{ id: 1 }, { unique: true }]],
  hosts: [[{ id: 1 }, { unique: true }]],
  events: [[{ id: 1 }, { unique: true }], [{ status: 1 }], [{ ownerId: 1 }]],
  crews: [[{ id: 1 }, { unique: true }], [{ status: 1 }]],
  memberships: [[{ crewId: 1, userId: 1 }, { unique: true }], [{ userId: 1 }]],
  joinRequests: [[{ id: 1 }, { unique: true }], [{ crewId: 1, userId: 1 }, { unique: true }], [{ userId: 1 }]], // one open request per person
  messages: [[{ crewId: 1, ts: -1 }], [{ userId: 1 }]],
  venues: [[{ id: 1 }, { unique: true }], [{ ownerId: 1 }]],
  reviews: [
    [{ bookingRef: 1 }, { unique: true, partialFilterExpression: { bookingRef: { $type: 'string' } } }], // one review per booking
    [{ venueId: 1, createdAt: -1 }], [{ hostId: 1, createdAt: -1 }]
  ],
  holds: [[{ id: 1 }, { unique: true }], [{ slotKey: 1 }, { unique: true }], [{ userId: 1 }]], // one hold per slot
  bookings: [
    [{ ref: 1 }, { unique: true }],
    [{ orderKey: 1 }, { unique: true, partialFilterExpression: { orderKey: { $type: 'string' } } }], // a double-tap never books twice
    [{ slotKey: 1 }, { unique: true, name: 'one_active_booking_per_slot', partialFilterExpression: { slotKey: { $type: 'string' }, status: { $in: ACTIVE } } }],
    [{ userId: 1, whenTs: 1 }], [{ type: 1, itemId: 1, whenTs: 1, status: 1 }], [{ status: 1, createdAt: 1 }], [{ status: 1, whenTs: 1 }]
  ],
  reports: [[{ id: 1 }, { unique: true }]],
  verifications: [[{ id: 1 }, { unique: true }]],
  venueRequests: [[{ id: 1 }, { unique: true }]],
  newsletter: [[{ email: 1 }, { unique: true }]],
  audit: [[{ ts: -1 }]]
};

const NO_ID = { _id: 0 };

/** Thin wrapper over a MongoDB collection: fomo documents carry their own `id`, so `_id` never leaves this file. */
class Table {
  constructor(raw) { this.raw = raw; }
  list(filter = {}, { sort, limit } = {}) {
    let c = this.raw.find(filter, { projection: NO_ID });
    if (sort) c = c.sort(sort);
    if (limit) c = c.limit(limit);
    return c.toArray();
  }
  get(filter) { return this.raw.findOne(filter, { projection: NO_ID }); }
  async has(filter) { return !!(await this.raw.findOne(filter, { projection: { _id: 1 } })); }
  count(filter = {}) { return this.raw.countDocuments(filter); }
  async add(doc) { await this.raw.insertOne({ ...doc }); return doc; }
  async addMany(docs) { if (docs.length) await this.raw.insertMany(docs.map((d) => ({ ...d }))); }
  /** Atomically updates the one document that still matches, and returns it (or null if nothing matched). */
  change(filter, update, opts = {}) { return this.raw.findOneAndUpdate(filter, update, { returnDocument: 'after', projection: NO_ID, ...opts }); }
  changeAll(filter, update) { return this.raw.updateMany(filter, update); }
  remove(filter) { return this.raw.deleteMany(filter); }
  aggregate(pipeline) { return this.raw.aggregate(pipeline).toArray(); }
}

class Store {
  constructor(client, dbName) {
    this.client = client;
    this.mongo = client.db(dbName);
    this.name = dbName;
    this.db = {};
    COLLECTIONS.forEach((n) => { this.db[n] = new Table(this.mongo.collection(n)); });
  }

  static async connect({ uri = DEFAULT_URI, dbName = DEFAULT_DB } = {}) {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000, appName: 'fomo' });
    try { await client.connect(); await client.db(dbName).command({ ping: 1 }); }
    catch (err) { await client.close().catch(() => {}); throw err; }
    return new Store(client, dbName);
  }

  async ensureIndexes() {
    for (const [name, list] of Object.entries(INDEXES)) {
      for (const [keys, opts] of list) await this.mongo.collection(name).createIndex(keys, opts || {});
    }
    await this.dropOldIndexes(); // only after its replacement exists
  }

  /** Databases made before phone sign-up have an email index that allows only one account without an email. */
  async dropOldIndexes() {
    try { await this.mongo.collection('users').dropIndex('email_1'); } catch (err) { if (![26, 27].includes(err.code)) throw err; }
  }

  /** True once the starting data has been written. */
  ready() { return this.db.meta.has({ id: 'schema' }); }

  /** Writes a complete data set ({ collectionName: [docs] }) into an empty database. The marker goes last. */
  async fill(sets) {
    await this.ensureIndexes();
    for (const name of COLLECTIONS) if (sets[name]) await this.db[name].addMany(sets[name]);
    await this.db.meta.add({ id: 'schema', version: 3, createdAt: Date.now() });
  }

  ping() { return this.mongo.command({ ping: 1 }); }
  drop() { return this.mongo.dropDatabase(); }
  close() { return this.client.close(); }
}

/** Was this write refused by a unique index? Pass a field to ask about one index in particular. */
function isDuplicate(err, field) {
  return !!err && err.code === 11000 && (!field || !!(err.keyPattern && field in err.keyPattern));
}

/** Request input used in a query must be a plain string: an object like { $ne: null } would be read as a query operator. */
const text = (v) => (typeof v === 'string' ? v : '');

/** Runs tasks that share a key one after another, within this server process. */
const queues = new Map();
function inTurn(key, fn) {
  const run = (queues.get(key) || Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {});
  queues.set(key, tail);
  tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
  return run;
}

module.exports = { Store, ACTIVE, DEFAULT_URI, DEFAULT_DB, isDuplicate, text, inTurn };
