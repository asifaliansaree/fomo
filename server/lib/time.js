'use strict';
// All dates in FOMO are Pakistan Standard Time (UTC+5, no daylight saving).
const PKT = 5 * 3600e3;
const DAY = 864e5;

function pk(ts) {
  const d = new Date(ts + PKT);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay(), h: d.getUTCHours(), mi: d.getUTCMinutes() };
}

/** Timestamp of midnight PKT for the day containing `now`. */
function dayStartPk(now = Date.now()) {
  const p = pk(now);
  return Date.UTC(p.y, p.m, p.d) - PKT;
}

/** 'YYYY-MM-DD' for a timestamp, in PKT. */
function ymd(ts) {
  const p = pk(ts);
  return `${p.y}-${String(p.m + 1).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** Midnight PKT for a 'YYYY-MM-DD' string, or null if invalid. */
function parseYmd(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const ts = Date.UTC(y, m - 1, d) - PKT;
  return ymd(ts) === s ? ts : null;
}

function hm(s) {
  const [h, m] = String(s).split(':').map(Number);
  return h * 60 + m;
}

/**
 * Seeded events repeat weekly (dow + week offset) so the sample data never goes stale.
 * Events created by organizers carry absolute startTs / endTs instead.
 */
function eventTimes(e, now = Date.now()) {
  if (typeof e.startTs === 'number') return { ts: e.startTs, endTs: e.endTs };
  const today = dayStartPk(now);
  const todayDow = pk(now).dow;
  let off = (e.dow - todayDow + 7) % 7 + 7 * e.week;
  if (off === 0 && today + hm(e.start) * 6e4 < now) off += 7;
  const ts = today + off * DAY + hm(e.start) * 6e4;
  let endTs = today + off * DAY + hm(e.end) * 6e4;
  if (endTs <= ts) endTs += DAY;
  return { ts, endTs };
}

module.exports = { PKT, DAY, pk, dayStartPk, ymd, parseYmd, hm, eventTimes };
