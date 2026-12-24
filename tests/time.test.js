'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { dayStartPk, ymd, parseYmd } = require('../server/lib/time');

test('the Pakistan booking date changes at 19:00 UTC, including at New Year', () => {
  const midnight = Date.parse('2026-12-31T19:00:00Z');
  assert.equal(ymd(midnight - 1), '2026-12-31');
  assert.equal(ymd(midnight), '2027-01-01');
  assert.equal(dayStartPk(midnight + 1), midnight);
  assert.equal(parseYmd('2027-01-01'), midnight);
});

test('booking dates accept leap days but reject overflow and malformed input', () => {
  assert.equal(parseYmd('2024-02-29'), Date.parse('2024-02-29T00:00:00+05:00'));
  for (const value of ['2025-02-29', '2026-04-31', '2026-13-01', '2026-1-01', '', null]) {
    assert.equal(parseYmd(value), null, String(value));
  }
});
