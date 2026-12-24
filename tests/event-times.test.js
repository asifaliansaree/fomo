'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { eventTimes } = require('../server/lib/time');

const friday = { dow: 5, week: 0, start: '23:30', end: '01:00' };

test('a Friday night event ends on Saturday even across a month boundary', () => {
  const now = Date.parse('2026-07-31T23:30:00+05:00');
  assert.deepEqual(eventTimes(friday, now), {
    ts: now,
    endTs: Date.parse('2026-08-01T01:00:00+05:00')
  });
});

test('weekly sample events advance after the start while organizer dates stay fixed', () => {
  const startTs = Date.parse('2026-07-31T23:30:00+05:00');
  const endTs = Date.parse('2026-08-01T01:00:00+05:00');
  const now = startTs + 1;
  assert.deepEqual(eventTimes(friday, now), {
    ts: Date.parse('2026-08-07T23:30:00+05:00'),
    endTs: Date.parse('2026-08-08T01:00:00+05:00')
  });
  assert.deepEqual(eventTimes({ startTs, endTs }, now), { ts: startTs, endTs });
});
